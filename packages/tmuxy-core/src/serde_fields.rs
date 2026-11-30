//! The field names a struct has on the wire, as serde names them (its
//! `rename` and `rename_all` applied), read from its derived `Deserialize`
//! without a value to deserialize.
//!
//! What the client's wire schemas are held to (`tests/generated_constants.rs`
//! writes them out) and what the delta encoder is checked against.

use serde::de::{self, Deserialize, Deserializer, Visitor};

/// What the probe ends with: the struct's fields, or `None` for a type that
/// is no plain struct (a map, an enum, a struct with `flatten`).
#[derive(Debug)]
struct Probe(Option<&'static [&'static str]>);

impl std::fmt::Display for Probe {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str("field-name probe")
    }
}

impl std::error::Error for Probe {}

impl de::Error for Probe {
    fn custom<T: std::fmt::Display>(_: T) -> Self {
        Probe(None)
    }
}

struct FieldProbe;

impl<'de> Deserializer<'de> for FieldProbe {
    type Error = Probe;

    fn deserialize_any<V: Visitor<'de>>(self, _: V) -> Result<V::Value, Probe> {
        Err(Probe(None))
    }

    fn deserialize_struct<V: Visitor<'de>>(
        self,
        _name: &'static str,
        fields: &'static [&'static str],
        _visitor: V,
    ) -> Result<V::Value, Probe> {
        Err(Probe(Some(fields)))
    }

    serde::forward_to_deserialize_any! {
        bool i8 i16 i32 i64 i128 u8 u16 u32 u64 u128 f32 f64 char str string
        bytes byte_buf option unit unit_struct newtype_struct seq tuple
        tuple_struct map enum identifier ignored_any
    }
}

/// `T`'s wire field names in declaration order, or `None` when `T` is no
/// plain struct.
pub fn names<'de, T: Deserialize<'de>>() -> Option<&'static [&'static str]> {
    match T::deserialize(FieldProbe) {
        Err(Probe(fields)) => fields,
        Ok(_) => None,
    }
}

#[cfg(test)]
mod tests {
    #[derive(serde::Deserialize)]
    #[serde(rename_all = "camelCase")]
    struct Renamed {
        cell_px: u32,
        #[serde(rename = "kind")]
        r#type: String,
    }

    #[test]
    fn names_honour_serdes_renames() {
        assert_eq!(super::names::<Renamed>(), Some(&["cellPx", "kind"][..]));
        let read: Renamed =
            serde_json::from_str(r#"{"cellPx": 9, "kind": "x"}"#).unwrap_or_else(|e| panic!("{e}"));
        assert_eq!((read.cell_px, read.r#type.as_str()), (9, "x"));
    }

    #[test]
    fn a_map_has_no_names() {
        assert_eq!(
            super::names::<std::collections::HashMap<String, u32>>(),
            None
        );
    }
}
