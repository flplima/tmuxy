//! The image types a paste may carry, each told by its signature and sized
//! from its header alone: the pixels are never decoded.

use crate::image_header::RasterFormat;

const MAX_PIXELS: u64 = 40_000_000;

#[derive(Clone, Copy)]
pub(super) enum ImageFormat {
    Png,
    Jpeg,
    Webp,
    Gif,
}

impl ImageFormat {
    pub(super) fn from_content_type(content_type: &str) -> Option<Self> {
        match RasterFormat::from_mime(content_type)? {
            RasterFormat::Png => Some(Self::Png),
            RasterFormat::Jpeg => Some(Self::Jpeg),
            RasterFormat::Webp => Some(Self::Webp),
            RasterFormat::Gif => Some(Self::Gif),
        }
    }

    fn raster(self) -> RasterFormat {
        match self {
            Self::Png => RasterFormat::Png,
            Self::Jpeg => RasterFormat::Jpeg,
            Self::Webp => RasterFormat::Webp,
            Self::Gif => RasterFormat::Gif,
        }
    }

    /// The file name's ending, dot included.
    pub(super) fn suffix(self) -> &'static str {
        match self {
            Self::Png => ".png",
            Self::Jpeg => ".jpg",
            Self::Webp => ".webp",
            Self::Gif => ".gif",
        }
    }

    /// Whether `body` starts as this format does and says it holds between
    /// one pixel and the limit.
    pub(super) fn accepts(self, body: &[u8]) -> bool {
        self.raster()
            .dimensions(body)
            .is_some_and(|(width, height)| {
                width > 0 && height > 0 && u64::from(width) * u64::from(height) <= MAX_PIXELS
            })
    }
}
