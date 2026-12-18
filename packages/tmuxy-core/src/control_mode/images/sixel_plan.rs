//! What a Sixel payload will make icy_sixel do, read before it is decoded:
//! the canvas it ends on, what growing that canvas a step at a time copies,
//! and whether sizing it up front would change the picture.

/// What one Sixel payload asks of the decoder.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) struct SixelPlan {
    /// The canvas the decoder ends on, in pixels: the raster attributes'
    /// `Ph;Pv`, or the furthest column a sixel (with its `!n` repeat)
    /// reaches and six rows per band up to the last one a sixel is drawn
    /// in, whichever is larger; at least one row.
    pub width: usize,
    pub height: usize,
    /// The bytes the decoder copies when it grows the canvas as the payload
    /// reaches past it: the whole canvas, at each step.
    pub growth_bytes: usize,
    /// Where raster attributes for the whole canvas can go so the decoder
    /// allocates it once, leaving the picture as it was: just before the
    /// first growth. `None` when the canvas never grows, or when colour 0 is
    /// set again between its first growth and its last: the decoder fills
    /// new canvas with colour 0 as it is at that moment.
    pub size_at: Option<usize>,
}

impl SixelPlan {
    /// The canvas, as `(width, height)`.
    pub fn extent(&self) -> (usize, usize) {
        (self.width, self.height)
    }
}

/// The decimal number at `payload[*i..]`, `i` left past its digits; 0 when
/// there is none.
fn number(payload: &[u8], i: &mut usize) -> usize {
    let mut n = 0usize;
    while let Some(d) = payload.get(*i).filter(|b| b.is_ascii_digit()) {
        n = n.saturating_mul(10).saturating_add(usize::from(d - b'0'));
        *i += 1;
    }
    n
}

/// The four parameters of the raster attributes that start at `payload[*i]`
/// (`"Pan;Pad;Ph;Pv`), `i` left past them; one left out is 0.
fn raster_attributes(payload: &[u8], i: &mut usize) -> [usize; 4] {
    *i += 1;
    let mut params = [0usize; 4];
    for (k, slot) in params.iter_mut().enumerate() {
        *slot = number(payload, i);
        if k < 3 && payload.get(*i) == Some(&b';') {
            *i += 1;
        } else {
            break;
        }
    }
    params
}

/// Read `payload` the way icy_sixel does: a `!n` repeat is held until the
/// next sixel byte spends it, however many other bytes come between; a
/// raster attribute grows the canvas to what it declares at once.
pub(super) fn sixel_plan(payload: &[u8]) -> SixelPlan {
    let mut canvas = (0usize, 0usize);
    let mut growth_bytes = 0usize;
    let mut first_growth = None;
    let mut last_growth = None;
    let mut recolour_after_growth = None;
    let mut grow = |at: usize, w: usize, h: usize, canvas: &mut (usize, usize)| {
        if w > canvas.0 || h > canvas.1 {
            *canvas = (w.max(canvas.0), h.max(canvas.1));
            growth_bytes =
                growth_bytes.saturating_add(canvas.0.saturating_mul(canvas.1).saturating_mul(4));
            first_growth.get_or_insert(at);
            last_growth = Some(at);
        }
    };
    let mut width = 0usize;
    let mut bands = 1usize;
    let mut drawn_bands = 0usize;
    let mut declared = (0usize, 0usize);
    let mut declared_height = 0usize;
    let mut x = 0usize;
    let mut repeat = 1usize;
    let mut i = 0;
    while i < payload.len() {
        let at = i;
        match payload[i] {
            b'"' => {
                let params = raster_attributes(payload, &mut i);
                width = width.max(params[2]);
                declared_height = declared_height.max(params[3]);
                declared = (
                    if params[2] > 0 { params[2] } else { declared.0 },
                    if params[3] > 0 { params[3] } else { declared.1 },
                );
                if declared != (0, 0) {
                    grow(at, declared.0.max(1), declared.1.max(1), &mut canvas);
                }
            }
            b'#' => {
                i += 1;
                // Colour 0 (or no index, which is 0) followed by more
                // parameters may set colour 0 again.
                if number(payload, &mut i) == 0 && payload.get(i) == Some(&b';') && canvas != (0, 0)
                {
                    recolour_after_growth.get_or_insert(at);
                }
            }
            b'!' => {
                i += 1;
                repeat = number(payload, &mut i).max(1);
            }
            b'$' => {
                x = 0;
                i += 1;
            }
            b'-' => {
                x = 0;
                bands = bands.saturating_add(1);
                i += 1;
            }
            0x3F..=0x7E => {
                x = x.saturating_add(std::mem::replace(&mut repeat, 1));
                width = width.max(x);
                drawn_bands = bands;
                grow(at, x, bands.saturating_mul(6), &mut canvas);
                i += 1;
            }
            _ => i += 1,
        }
    }
    SixelPlan {
        width,
        height: drawn_bands.saturating_mul(6).max(declared_height).max(1),
        growth_bytes,
        size_at: match (recolour_after_growth, last_growth) {
            (Some(recolour), Some(last)) if recolour < last => None,
            _ => first_growth,
        },
    }
}
