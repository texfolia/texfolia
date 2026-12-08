//! Changed from Harper's harper-brill 3.2.0: `burn_chunker` returns the Brill
//! chunker, and the Burn model files are gone.

use std::sync::{Arc, LazyLock};

pub use harper_pos_utils::{BrillChunker, BrillTagger, Chunker, FreqDict, Tagger, UPOS};

const BRILL_TAGGER_SOURCE: &str =
    include_str!(concat!(env!("HARPER_BRILL_MODELS_DIR"), "/trained_tagger_model.json"));

static BRILL_TAGGER: LazyLock<Arc<BrillTagger<FreqDict>>> =
    LazyLock::new(|| Arc::new(serde_json::from_str(BRILL_TAGGER_SOURCE).unwrap()));

/// Get a copy of a shared, lazily-initialized [`BrillTagger`].
pub fn brill_tagger() -> Arc<BrillTagger<FreqDict>> {
    (*BRILL_TAGGER).clone()
}

const BRILL_CHUNKER_SOURCE: &str =
    include_str!(concat!(env!("HARPER_BRILL_MODELS_DIR"), "/trained_chunker_model.json"));

static BRILL_CHUNKER: LazyLock<Arc<BrillChunker>> =
    LazyLock::new(|| Arc::new(serde_json::from_str(BRILL_CHUNKER_SOURCE).unwrap()));

/// Get a copy of a shared, lazily-initialized [`BrillChunker`].
pub fn brill_chunker() -> Arc<BrillChunker> {
    (*BRILL_CHUNKER).clone()
}

/// harper-core calls this for noun-phrase chunks. Upstream it is a Burn
/// neural network; here it is the Brill chunker.
pub fn burn_chunker() -> Arc<BrillChunker> {
    brill_chunker()
}
