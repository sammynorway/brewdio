use std::sync::Arc;

use axum::extract::{Path, State};
use axum::http::{header, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::Json;
use brewdio_core::keg::{Keg, KegStatus};
use brewdio_persistence::connection::{Connection, Value};
use serde::Serialize;

use crate::auth::routes::AppState;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct PublicKeg {
    name: String,
    owner: String,
    keg_type: String,
    capacity_liters: f64,
    status: KegStatus,
    beer_name: String,
    remaining_liters: Option<f64>,
    last_cleaned: Option<String>,
    filled_at: Option<String>,
}

impl From<Keg> for PublicKeg {
    fn from(keg: Keg) -> Self {
        let filled_at = if keg.status == KegStatus::Filled {
            keg.fills.last().map(|fill| fill.filled_at.clone())
        } else {
            None
        };
        Self {
            name: keg.name,
            owner: keg.owner,
            keg_type: keg.keg_type,
            capacity_liters: keg.capacity_liters,
            status: keg.status,
            beer_name: keg.beer_name,
            remaining_liters: keg.remaining_liters,
            last_cleaned: keg.last_cleaned,
            filled_at,
        }
    }
}

pub async fn public_keg(Path(id): Path<String>, State(state): State<Arc<AppState>>) -> Response {
    let Ok(id) = id.parse::<ulid::Ulid>() else {
        return StatusCode::NOT_FOUND.into_response();
    };
    let id = id.to_string();
    let conn = state.conn.lock().unwrap_or_else(|error| error.into_inner());
    let row = conn.query_one(
        "SELECT data FROM keg WHERE id = ?1 AND is_deleted = FALSE AND user_id IS NOT NULL",
        &[Value::Text(&id)],
        |row| row.get_text(0),
    );
    match row {
        Ok(Some(data)) => match serde_json::from_str::<Keg>(&data) {
            Ok(keg) => (
                [(header::CACHE_CONTROL, "no-store")],
                Json(PublicKeg::from(keg)),
            )
                .into_response(),
            Err(_) => StatusCode::INTERNAL_SERVER_ERROR.into_response(),
        },
        Ok(None) => StatusCode::NOT_FOUND.into_response(),
        Err(_) => StatusCode::INTERNAL_SERVER_ERROR.into_response(),
    }
}
