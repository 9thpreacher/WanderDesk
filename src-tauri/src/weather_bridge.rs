use serde::{Deserialize, Serialize};
use std::sync::{Arc, Mutex};
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Emitter};

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum WeatherCondition {
    Clear,
    Cloudy,
    Rain,
    Snow,
    Fog,
    Windy,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WeatherSnapshot {
    pub temperature_c: f64,
    pub wind_speed_kmh: f64,
    pub weather_code: i32,
    pub condition: WeatherCondition,
    pub city_name: String,
    pub updated_at_ms: u64,
    pub is_fallback: bool,
}

#[derive(Debug, Deserialize)]
struct OpenMeteoResponse {
    current: Option<OpenMeteoCurrent>,
}

#[derive(Debug, Deserialize)]
struct OpenMeteoCurrent {
    temperature_2m: f64,
    wind_speed_10m: f64,
    weather_code: i32,
}

#[derive(Debug, Clone)]
struct WeatherLocation {
    latitude: f64,
    longitude: f64,
    city_name: String,
}

#[derive(Clone)]
pub struct WeatherBridgeState {
    location: Arc<Mutex<WeatherLocation>>,
    cached: Arc<Mutex<WeatherSnapshot>>,
}

impl WeatherBridgeState {
    pub fn new() -> Self {
        Self {
            location: Arc::new(Mutex::new(WeatherLocation {
                latitude: 30.6586,
                longitude: 104.0648,
                city_name: "成都".to_string(),
            })),
            cached: Arc::new(Mutex::new(WeatherSnapshot {
                temperature_c: 21.0,
                wind_speed_kmh: 7.5,
                weather_code: 0,
                condition: WeatherCondition::Clear,
                city_name: "成都".to_string(),
                updated_at_ms: now_ms(),
                is_fallback: true,
            })),
        }
    }

    pub fn set_location(&self, latitude: f64, longitude: f64, city_name: String) {
        let mut loc = self.location.lock().unwrap();
        loc.latitude = latitude;
        loc.longitude = longitude;
        loc.city_name = city_name;
    }

    pub fn get_cached(&self) -> WeatherSnapshot {
        self.cached.lock().unwrap().clone()
    }

    pub async fn fetch_and_emit(&self, app: &AppHandle) -> WeatherSnapshot {
        let loc = self.location.lock().unwrap().clone();
        let url = format!(
            "https://api.open-meteo.com/v1/forecast?latitude={:.4}&longitude={:.4}&current=temperature_2m,weather_code,wind_speed_10m&timezone=auto",
            loc.latitude, loc.longitude
        );

        let client = reqwest::Client::builder()
            .timeout(Duration::from_secs(8))
            .build();

        let result = match client {
            Ok(c) => match c.get(&url).send().await {
                Ok(resp) => resp.json::<OpenMeteoResponse>().await.ok(),
                Err(_) => None,
            },
            Err(_) => None,
        };

        let snapshot = if let Some(OpenMeteoResponse {
            current: Some(cur),
        }) = result
        {
            let condition = map_wmo_code(cur.weather_code, cur.wind_speed_10m);
            let fresh = WeatherSnapshot {
                temperature_c: cur.temperature_2m,
                wind_speed_kmh: cur.wind_speed_10m,
                weather_code: cur.weather_code,
                condition,
                city_name: loc.city_name,
                updated_at_ms: now_ms(),
                is_fallback: false,
            };
            *self.cached.lock().unwrap() = fresh.clone();
            fresh
        } else {
            // Silent fallback to cached weather or default clear sky.
            let mut fallback = self.cached.lock().unwrap().clone();
            fallback.city_name = loc.city_name;
            fallback.is_fallback = true;
            fallback
        };

        let _ = app.emit("weather-update", snapshot.clone());
        snapshot
    }

    pub fn spawn_periodic_refresh(&self, app: AppHandle) {
        let state = self.clone();
        tauri::async_runtime::spawn(async move {
            loop {
                state.fetch_and_emit(&app).await;
                // Refresh every 30 minutes per specification.
                tokio::time::sleep(Duration::from_secs(30 * 60)).await;
            }
        });
    }
}

fn map_wmo_code(code: i32, wind_speed_kmh: f64) -> WeatherCondition {
    match code {
        0 | 1 => {
            if wind_speed_kmh >= 28.0 {
                WeatherCondition::Windy
            } else {
                WeatherCondition::Clear
            }
        }
        2 | 3 => {
            if wind_speed_kmh >= 30.0 {
                WeatherCondition::Windy
            } else {
                WeatherCondition::Cloudy
            }
        }
        45 | 48 => WeatherCondition::Fog,
        51..=67 | 80..=82 | 95..=99 => WeatherCondition::Rain,
        71..=77 | 85 | 86 => WeatherCondition::Snow,
        _ => WeatherCondition::Clear,
    }
}

fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis() as u64
}
