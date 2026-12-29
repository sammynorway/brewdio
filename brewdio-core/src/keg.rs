#[derive(Clone, Debug, serde::Serialize, serde::Deserialize, PartialEq, Eq)]
#[cfg_attr(feature = "crdt", derive(autosurgeon::Reconcile, autosurgeon::Hydrate))]
#[serde(rename_all = "snake_case")]
pub enum KegStatus {
    Unknown,
    Clean,
    Filled,
    Dirty,
    Infected,
    Maintenance,
}

#[derive(Clone, Debug, serde::Serialize, serde::Deserialize)]
#[cfg_attr(feature = "crdt", derive(autosurgeon::Reconcile, autosurgeon::Hydrate))]
#[serde(rename_all = "camelCase")]
pub struct Keg {
    pub id: String,
    pub name: String,
    pub owner: String,
    pub keg_type: String,
    pub capacity_liters: f64,
    pub status: KegStatus,
    pub beer_name: String,
    pub remaining_liters: Option<f64>,
    pub last_cleaned: Option<String>,
    pub notes: String,
    #[serde(default)]
    #[cfg_attr(feature = "crdt", autosurgeon(missing = "empty_fills"))]
    pub fills: Vec<KegFill>,
    #[serde(default)]
    #[cfg_attr(feature = "crdt", autosurgeon(missing = "no_date"))]
    pub last_emptied: Option<String>,
}

fn no_date() -> Option<String> {
    None
}

fn empty_fills() -> Vec<KegFill> {
    Vec::new()
}

#[derive(Clone, Debug, serde::Serialize, serde::Deserialize)]
#[cfg_attr(feature = "crdt", derive(autosurgeon::Reconcile, autosurgeon::Hydrate))]
#[serde(rename_all = "camelCase")]
pub struct KegFill {
    pub id: String,
    pub batch_id: String,
    pub batch_name: String,
    pub liters: f64,
    pub filled_at: String,
    #[serde(default)]
    #[cfg_attr(feature = "crdt", autosurgeon(missing = "no_date"))]
    pub emptied_at: Option<String>,
}

#[derive(Clone, Debug, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct KegAllocation {
    pub keg_id: String,
    pub liters: f64,
}

impl Keg {
    pub fn validate(&self) -> Result<(), &'static str> {
        if self.name.trim().is_empty() || self.owner.trim().is_empty() {
            return Err("Name and owner are required");
        }
        if !self.capacity_liters.is_finite() || self.capacity_liters <= 0.0 {
            return Err("Invalid capacity");
        }
        if self
            .remaining_liters
            .is_some_and(|v| !v.is_finite() || v < 0.0 || v > self.capacity_liters)
        {
            return Err("Invalid remaining volume");
        }
        Ok(())
    }
}
