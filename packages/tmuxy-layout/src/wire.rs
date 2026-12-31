//! What tmuxy and a layout's module say to each other: one JSON
//! [`Request`] in, one JSON [`Answer`] out.

use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};

use crate::{Arrangement, Drawing};

/// The value of one of the plugin's `[[settings]]`.
#[derive(Debug, Clone, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(untagged)]
pub enum Setting {
    Bool(bool),
    Int(i64),
    Text(String),
}

/// The plugin's settings in force, by key: none that is a secret.
pub type Settings = BTreeMap<String, Setting>;

/// A question for a layout, as [`Arrangement`]'s methods ask it.
#[derive(Debug, Clone, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(tag = "call", rename_all = "snake_case")]
pub enum Request {
    ExtraRows {
        layout: String,
        active: u32,
        /// The client's rows; none from a tmuxy that did not say them.
        #[serde(default)]
        screen: Option<u32>,
    },
    Arrange {
        layout: String,
        active: u32,
        #[serde(default)]
        size: Option<(u32, u32)>,
    },
    Undo {
        layout: String,
    },
    Draw {
        layout: String,
        active: u32,
        /// None from a tmuxy that did not say them.
        #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
        settings: Settings,
    },
    Land {
        layout: String,
        active: u32,
        pane: u32,
        place: usize,
    },
}

/// What it answers: `rows` for `extra_rows`, `drawing` for `draw`, `layout`
/// for the others, and none for "nothing to do".
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct Answer {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub rows: Option<u32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub layout: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub drawing: Option<Drawing>,
}

pub fn answer(to: &dyn Arrangement, request: &Request) -> Answer {
    let layout = match request {
        Request::ExtraRows {
            layout,
            active,
            screen,
        } => {
            let rows = match screen {
                Some(screen) => to.extra_rows_on(layout, *active, *screen),
                None => to.extra_rows(layout, *active),
            };
            return Answer {
                rows: Some(rows),
                ..Answer::default()
            };
        }
        Request::Draw {
            layout,
            active,
            settings,
        } => {
            return Answer {
                drawing: to.draw_with(layout, *active, settings),
                ..Answer::default()
            }
        }
        Request::Arrange {
            layout,
            active,
            size,
        } => to.arrange(layout, *active, *size),
        Request::Undo { layout } => to.undo(layout),
        Request::Land {
            layout,
            active,
            pane,
            place,
        } => to.land(layout, *active, *pane, *place),
    };
    Answer {
        layout,
        ..Answer::default()
    }
}

/// [`answer`], from and to JSON. A question a later tmuxy added, which this
/// crate does not know, is answered with nothing to do.
pub fn answer_bytes(to: &dyn Arrangement, request: &[u8]) -> Vec<u8> {
    let answered = serde_json::from_slice(request)
        .map(|request| answer(to, &request))
        .unwrap_or_default();
    serde_json::to_vec(&answered).unwrap_or_default()
}

/// Makes the crate a layout module: `export_layout!(MyLayout);`.
///
/// tmuxy asks `tmuxy_alloc` for room, writes the request there, and calls
/// `tmuxy_layout` with where it is and its length, which answers with where
/// its answer is (the high 32 bits) and that one's length (the low 32). Each
/// question is asked of a fresh instance, so nothing is freed.
#[macro_export]
macro_rules! export_layout {
    ($layout:expr) => {
        #[no_mangle]
        pub extern "C" fn tmuxy_alloc(len: u32) -> *mut u8 {
            Box::leak(vec![0u8; len as usize].into_boxed_slice()).as_mut_ptr()
        }

        /// # Safety
        /// `request` is `len` bytes from `tmuxy_alloc`.
        #[no_mangle]
        pub unsafe extern "C" fn tmuxy_layout(request: *const u8, len: u32) -> u64 {
            let request = std::slice::from_raw_parts(request, len as usize);
            let answer = Box::leak($crate::answer_bytes(&$layout, request).into_boxed_slice());
            ((answer.as_ptr() as usize as u64) << 32) | answer.len() as u64
        }
    };
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::Motion;

    #[derive(Debug)]
    struct Timed;

    impl Arrangement for Timed {
        fn arrange(&self, _: &str, _: u32, _: Option<(u32, u32)>) -> Option<String> {
            None
        }

        fn draw_with(&self, _: &str, _: u32, settings: &Settings) -> Option<Drawing> {
            let Some(Setting::Int(ms)) = settings.get("ms") else {
                return None;
            };
            let motion = Some(Motion {
                ms: u32::try_from(*ms).ok()?,
                curve: [0.0, 0.0, 1.0, 1.0],
            });
            Some(Drawing {
                motion,
                ..Drawing::default()
            })
        }
    }

    #[test]
    fn a_drawing_goes_by_the_settings_and_a_tmuxy_that_says_none_is_answered_too() {
        let ask = |rest: &str| {
            let request = format!(r#"{{"call":"draw","layout":"","active":1{rest}}}"#);
            let answer: Answer =
                serde_json::from_slice(&answer_bytes(&Timed, request.as_bytes())).unwrap();
            answer.drawing.and_then(|d| d.motion).map(|m| m.ms)
        };
        assert_eq!(
            ask(r#","settings":{"ms":90,"on":true,"name":"x"}"#),
            Some(90)
        );
        assert_eq!(ask(""), None);
    }
}
