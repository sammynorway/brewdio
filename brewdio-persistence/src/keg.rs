use crate::automerge::{new_ulid, reconcile_to_automerge};
use crate::connection::{Connection, DbError, Value};
use crate::protocol::DocType;
use crate::traits::{RemoteMergeable, SyncDocument, SyncRow};
use brewdio_core::keg::{Keg, KegAllocation, KegFill, KegStatus};

#[derive(
    Clone, Debug, serde::Serialize, serde::Deserialize, autosurgeon::Reconcile, autosurgeon::Hydrate,
)]
pub struct KegDocument {
    pub id: String,
    pub keg: Keg,
    pub is_deleted: bool,
}

pub struct KegRow {
    pub id: String,
    pub data: String,
    pub am_data: Vec<u8>,
    pub is_deleted: bool,
}

impl SyncDocument for KegDocument {
    fn id(&self) -> &str {
        &self.id
    }
    fn is_deleted(&self) -> bool {
        self.is_deleted
    }
    fn set_is_deleted(&mut self, deleted: bool) {
        self.is_deleted = deleted;
    }
}

impl SyncRow for KegRow {
    type Document = KegDocument;
    fn doc_type() -> DocType {
        DocType::Keg
    }
    fn id(&self) -> &str {
        &self.id
    }
    fn am_data(&self) -> &[u8] {
        &self.am_data
    }
    fn into_document(&self) -> Result<KegDocument, DbError> {
        Ok(KegDocument {
            id: self.id.clone(),
            keg: serde_json::from_str(&self.data).map_err(|e| DbError(e.to_string()))?,
            is_deleted: self.is_deleted,
        })
    }
}

fn read_row(row: &dyn crate::connection::Row) -> KegRow {
    KegRow {
        id: row.get_text(0),
        data: row.get_text(1),
        am_data: row.get_blob(2),
        is_deleted: row.get_bool(3),
    }
}

pub fn get_keg_row(conn: &(impl Connection + ?Sized), id: &str) -> Result<Option<KegRow>, DbError> {
    conn.query_one(
        "SELECT id,data,am_data,is_deleted FROM keg WHERE id=?1",
        &[Value::Text(id)],
        read_row,
    )
}

pub fn list_kegs(conn: &(impl Connection + ?Sized)) -> Result<Vec<Keg>, DbError> {
    conn.query_map(
        "SELECT id,data,am_data,is_deleted FROM keg WHERE is_deleted=FALSE ORDER BY name",
        &[],
        read_row,
    )?
    .into_iter()
    .map(|r| r.into_document().map(|d| d.keg))
    .collect()
}

pub fn create_keg(conn: &(impl Connection + ?Sized), keg: &Keg) -> Result<String, DbError> {
    let mut keg = keg.clone();
    keg.id = new_ulid();
    save(conn, &keg, None)?;
    Ok(keg.id)
}

pub fn update_keg(conn: &(impl Connection + ?Sized), id: &str, keg: &Keg) -> Result<(), DbError> {
    let existing = get_keg_row(conn, id)?
        .filter(|r| !r.is_deleted)
        .ok_or_else(|| DbError("Keg not found".into()))?;
    let mut keg = keg.clone();
    keg.id = id.to_string();
    // Keep recorded fills when editing the keg's other fields.
    let previous = existing.into_document()?.keg;
    keg.fills = previous.fills;
    keg.last_emptied = previous.last_emptied;
    save(conn, &keg, Some(&existing.am_data))
}

pub fn clean_keg(
    conn: &(impl Connection + ?Sized),
    id: &str,
    cleaned_on: &str,
    deep: bool,
) -> Result<(), DbError> {
    let row = get_keg_row(conn, id)?
        .filter(|row| !row.is_deleted)
        .ok_or_else(|| DbError("Keg not found".into()))?;
    let mut keg = row.into_document()?.keg;
    let expected_status = if deep {
        KegStatus::Infected
    } else {
        KegStatus::Dirty
    };
    if keg.status != expected_status || cleaned_on.is_empty() {
        return Err(DbError("KEG_NOT_READY_FOR_CLEANING".into()));
    }
    keg.status = KegStatus::Clean;
    keg.beer_name.clear();
    keg.remaining_liters = Some(0.0);
    keg.last_cleaned = Some(cleaned_on.to_string());
    save(conn, &keg, Some(&row.am_data))
}

pub fn empty_keg(
    conn: &(impl Connection + ?Sized),
    id: &str,
    emptied_at: &str,
) -> Result<(), DbError> {
    let row = get_keg_row(conn, id)?
        .filter(|row| !row.is_deleted)
        .ok_or_else(|| DbError("Keg not found".into()))?;
    let mut keg = row.into_document()?.keg;
    if keg.status != KegStatus::Filled || emptied_at.is_empty() {
        return Err(DbError("KEG_NOT_FILLED".into()));
    }
    keg.status = KegStatus::Dirty;
    keg.beer_name.clear();
    keg.remaining_liters = Some(0.0);
    keg.last_emptied = Some(emptied_at.to_string());
    if let Some(fill) = keg
        .fills
        .last_mut()
        .filter(|fill| fill.emptied_at.is_none())
    {
        fill.emptied_at = Some(emptied_at.to_string());
    }
    save(conn, &keg, Some(&row.am_data))
}

pub fn fill_kegs(
    conn: &(impl Connection + ?Sized),
    batch_id: &str,
    allocations: &[KegAllocation],
    filled_at: &str,
) -> Result<(), DbError> {
    if allocations.is_empty() || filled_at.is_empty() {
        return Err(DbError("KEG_INVALID_ALLOCATION".into()));
    }
    conn.execute_batch("BEGIN IMMEDIATE;")?;
    let result = (|| {
        let batch = crate::batch::get_batch(conn, batch_id)?
            .ok_or_else(|| DbError("KEG_BATCH_NOT_FOUND".into()))?;
        let mut seen = std::collections::HashSet::new();
        for allocation in allocations {
            if !seen.insert(&allocation.keg_id) {
                return Err(DbError("KEG_INVALID_ALLOCATION".into()));
            }
            let row = get_keg_row(conn, &allocation.keg_id)?
                .filter(|row| !row.is_deleted)
                .ok_or_else(|| DbError("KEG_NOT_AVAILABLE".into()))?;
            let mut keg = row.into_document()?.keg;
            if keg.status != KegStatus::Clean {
                return Err(DbError("KEG_NOT_AVAILABLE".into()));
            }
            if !allocation.liters.is_finite()
                || allocation.liters <= 0.0
                || allocation.liters > keg.capacity_liters
            {
                return Err(DbError("KEG_INVALID_ALLOCATION".into()));
            }
            keg.status = KegStatus::Filled;
            keg.beer_name = batch.data.recipe.name.clone();
            keg.remaining_liters = Some(allocation.liters);
            keg.fills.push(KegFill {
                id: new_ulid(),
                batch_id: batch.id.clone(),
                batch_name: batch.name.clone(),
                liters: allocation.liters,
                filled_at: filled_at.to_string(),
                emptied_at: None,
            });
            save(conn, &keg, Some(&row.am_data))?;
        }
        Ok(())
    })();
    match result {
        Ok(()) => conn.execute_batch("COMMIT;"),
        Err(error) => {
            let _ = conn.execute_batch("ROLLBACK;");
            Err(error)
        }
    }
}

fn save(
    conn: &(impl Connection + ?Sized),
    keg: &Keg,
    existing: Option<&[u8]>,
) -> Result<(), DbError> {
    keg.validate().map_err(|e| DbError(e.into()))?;
    let normalized = keg.name.trim().to_lowercase();
    if list_kegs(conn)?
        .iter()
        .any(|other| other.id != keg.id && other.name.trim().to_lowercase() == normalized)
    {
        return Err(DbError("KEG_NUMBER_DUPLICATE".into()));
    }
    let doc = KegDocument {
        id: keg.id.clone(),
        keg: keg.clone(),
        is_deleted: false,
    };
    let am_data = reconcile_to_automerge(&doc, existing).map_err(DbError)?;
    let data = serde_json::to_string(keg).map_err(|e| DbError(e.to_string()))?;
    let sql = if existing.is_some() {
        "UPDATE keg SET name=?2,data=?3,am_data=?4,is_dirty=TRUE WHERE id=?1"
    } else {
        "INSERT INTO keg (id,name,data,am_data,is_dirty) VALUES (?1,?2,?3,?4,TRUE)"
    };
    conn.execute(
        sql,
        &[
            Value::Text(&keg.id),
            Value::Text(&keg.name),
            Value::Text(&data),
            Value::Blob(&am_data),
        ],
    )?;
    Ok(())
}

impl RemoteMergeable for KegDocument {
    fn apply_hydrated(
        conn: &(impl Connection + ?Sized),
        id: &str,
        doc: &Self,
        am_data: &[u8],
        exists: bool,
    ) -> Result<(), DbError> {
        if doc.id != id || doc.keg.id != id {
            return Err(DbError("Keg ID mismatch".into()));
        }
        doc.keg.validate().map_err(|e| DbError(e.into()))?;
        let data = serde_json::to_string(&doc.keg).map_err(|e| DbError(e.to_string()))?;
        let sql = if exists {
            "UPDATE keg SET name=?2,data=?3,am_data=?4,is_deleted=?5 WHERE id=?1"
        } else {
            "INSERT INTO keg (id,name,data,am_data,is_deleted,is_dirty) VALUES (?1,?2,?3,?4,?5,FALSE)"
        };
        conn.execute(
            sql,
            &[
                Value::Text(id),
                Value::Text(&doc.keg.name),
                Value::Text(&data),
                Value::Blob(am_data),
                Value::Bool(doc.is_deleted),
            ],
        )?;
        Ok(())
    }
    fn apply_fallback(
        _: &(impl Connection + ?Sized),
        _: &str,
        _: &[u8],
        _: bool,
    ) -> Result<(), DbError> {
        Err(DbError("Invalid keg document".into()))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use brewdio_core::keg::KegStatus;

    #[test]
    fn keg_crud_and_remote_merge() {
        let local = crate::connection_native::open(":memory:").unwrap();
        let remote = crate::connection_native::open(":memory:").unwrap();
        let mut keg = Keg {
            id: String::new(),
            name: "FAT-001".into(),
            owner: "Anders".into(),
            keg_type: "Cornelius".into(),
            capacity_liters: 19.0,
            status: KegStatus::Unknown,
            beer_name: String::new(),
            remaining_liters: None,
            last_cleaned: None,
            notes: String::new(),
            fills: Vec::new(),
            last_emptied: None,
        };
        let id = create_keg(&local, &keg).unwrap();
        assert!(create_keg(&local, &keg).is_err());
        keg.name = " fat-001 ".into();
        assert!(create_keg(&local, &keg).is_err());
        keg.name = "0005".into();
        let second_id = create_keg(&local, &keg).unwrap();
        assert_ne!(id, second_id);
        keg.name = "FAT-001".into();
        assert!(update_keg(&local, &second_id, &keg).is_err());
        keg.status = KegStatus::Infected;
        update_keg(&local, &id, &keg).unwrap();
        let bytes = get_keg_row(&local, &id).unwrap().unwrap().am_data;
        crate::db::apply_remote_merge_doc(&remote, DocType::Keg, &id, &bytes).unwrap();
        let received = list_kegs(&remote).unwrap().pop().unwrap();
        assert_eq!(received.id, id);
        assert_eq!(received.status, KegStatus::Infected);
        keg.remaining_liters = Some(20.0);
        assert!(update_keg(&local, &id, &keg).is_err());
    }
}
