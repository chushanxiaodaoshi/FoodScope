"""Offline multilingual E5 index. Run this module once after importing reviews."""
from functools import lru_cache
from hashlib import sha256
from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parent
INDEX = ROOT / "data" / "semantic-index.npz"
MODELS = ROOT / "data" / "embedding-models"
MODEL = "intfloat/multilingual-e5-small"


def fingerprint(text):
    return sha256(text.encode("utf-8")).hexdigest()


@lru_cache(maxsize=2)
def encoder(offline):
    dependencies = ROOT / ".embedding-deps"
    if dependencies.is_dir() and str(dependencies) not in sys.path:
        sys.path.insert(0, str(dependencies))
    from fastembed import TextEmbedding
    from fastembed.common.model_description import ModelSource, PoolingType

    if MODEL not in {item["model"] for item in TextEmbedding.list_supported_models()}:
        TextEmbedding.add_custom_model(
            model=MODEL, pooling=PoolingType.MEAN, normalization=True,
            sources=ModelSource(hf=MODEL), dim=384, model_file="onnx/model.onnx",
        )
    return TextEmbedding(model_name=MODEL, cache_dir=str(MODELS),
                         threads=4, local_files_only=offline)


@lru_cache(maxsize=1)
def load_index(version):
    model = encoder(True)
    import numpy as np

    with np.load(INDEX, allow_pickle=False) as file:
        if file["model"].item() != MODEL:
            return None
        positions = {}
        for position, key in enumerate(zip(file["ids"], file["hashes"])):
            positions.setdefault(key, []).append(position)
        return model, positions, file["vectors"]


@lru_cache(maxsize=128)
def query_vector(question):
    vector = next(encoder(True).embed(["query: " + question]))
    return vector / max(float((vector @ vector) ** 0.5), 1e-12)


def semantic_scores(reviews, question):
    if not reviews or not INDEX.is_file():
        return {}
    try:
        index = load_index(INDEX.stat().st_mtime_ns)
        if index is None:
            return {}
        _, positions, vectors = index
        keys = [(row["id"], fingerprint(row["text"])) for row in reviews]
        if any(key not in positions for key in keys):
            return {}
        rows = [(key[0], position) for key in keys for position in positions[key]]
        scores = vectors[[position for _, position in rows]] @ query_vector(question)
        maxima = {}
        for (review_id, _), score in zip(rows, scores):
            maxima[review_id] = max(maxima.get(review_id, -1.0), float(score))
        return maxima
    except (OSError, ImportError, ValueError, KeyError, RuntimeError) as error:
        print(f"FoodScope semantic search unavailable: {type(error).__name__}", file=sys.stderr)
        return {}


def build():
    from server import read_data

    data = read_data()
    if data["meta"]["mode"] != "real" or not data["reviews"]:
        raise SystemExit("先导入真实 Yelp 样本。")
    model = encoder(False)
    import numpy as np

    ids, hashes, passages = [], [], []
    for row in data["reviews"]:
        words = row["text"].split()
        digest = fingerprint(row["text"])
        for start in range(0, max(1, len(words)-40), 180):
            passages.append("passage: " + " ".join(words[start:start+220]))
            ids.append(row["id"])
            hashes.append(digest)
            if start+220 >= len(words):
                break
    vectors = np.stack(list(model.embed(passages, batch_size=16))).astype(np.float32)
    vectors /= np.maximum(np.linalg.norm(vectors, axis=1, keepdims=True), 1e-12)
    temporary = INDEX.with_name("semantic-index.tmp.npz")
    np.savez(temporary, model=MODEL, ids=ids, hashes=hashes, vectors=vectors)
    temporary.replace(INDEX)
    print(f"Indexed {len(passages):,} passages from {len(data['reviews']):,} reviews.")


if __name__ == "__main__":
    build()
