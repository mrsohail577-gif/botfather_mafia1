"""Phase 2 Starter Kit generators: Local 2B-4B Unsloth QLoRA script & Private Local-Only Device Mesh daemon."""

from __future__ import annotations

ALLOWED_BASE_MODELS = {
    "qwen3b": "unsloth/Qwen2.5-3B-Instruct-bnb-4bit",
    "gemma4b": "unsloth/gemma-3-4b-it-unsloth-bnb-4bit",
    "llama3b": "unsloth/Llama-3.2-3B-Instruct-bnb-4bit",
}


def build_unsloth_training_script(model_key: str = "qwen3b") -> str:
    """Generate a ready-to-run local Unsloth QLoRA fine-tuning script exporting Q4_K_M GGUF."""
    base_model = ALLOWED_BASE_MODELS.get(model_key, ALLOWED_BASE_MODELS["qwen3b"])
    return f'''"""Botfather Mafia — Local 2B-4B Personal Clone Fine-Tuning Script (Unsloth QLoRA).

Usage (run locally on your Windows/Linux GPU PC or Colab GPU):
  pip install unsloth datasets trl
  python train_personal_clone.py --dataset botfather_clone_training.jsonl

Outputs:
  ./botfather_clone_gguf/   -> Q4_K_M GGUF ready for Ollama (Windows/Mac) & Android llama.cpp
  ./botfather_clone_lora/   -> LoRA adapter ready for Apple Silicon MLX conversion
"""

from __future__ import annotations

import argparse
from pathlib import Path


def main() -> None:
    parser = argparse.ArgumentParser(description="Fine-tune your private 2B-4B Botfather personal clone.")
    parser.add_argument("--dataset", default="botfather_clone_training.jsonl", help="Exported JSONL path")
    parser.add_argument("--base-model", default="{base_model}", help="Base 2B-4B model ID")
    parser.add_argument("--epochs", type=int, default=2, help="Training epochs")
    parser.add_argument("--max-seq-len", type=int, default=2048, help="Context window length")
    args = parser.parse_args()

    dataset_path = Path(args.dataset)
    if not dataset_path.exists():
        raise SystemExit(f"Dataset file not found: {{dataset_path}}")

    from datasets import load_dataset
    from trl import SFTConfig, SFTTrainer
    from unsloth import FastLanguageModel

    model, tokenizer = FastLanguageModel.from_pretrained(
        model_name=args.base_model,
        max_seq_length=args.max_seq_len,
        dtype=None,
        load_in_4bit=True,
    )

    model = FastLanguageModel.get_peft_model(
        model,
        r=16,
        target_modules=["q_proj", "k_proj", "v_proj", "o_proj", "gate_proj", "up_proj", "down_proj"],
        lora_alpha=16,
        lora_dropout=0,
        bias="none",
        use_gradient_checkpointing="unsloth",
        random_state=42,
    )

    raw_ds = load_dataset("json", data_files=str(dataset_path), split="train")

    def format_example(example: dict) -> dict:
        text = tokenizer.apply_chat_template(
            example["messages"],
            tokenize=False,
            add_generation_prompt=False,
        )
        return {{"text": text}}

    ds = raw_ds.map(format_example)

    trainer = SFTTrainer(
        model=model,
        tokenizer=tokenizer,
        train_dataset=ds,
        dataset_text_field="text",
        max_seq_length=args.max_seq_len,
        args=SFTConfig(
            per_device_train_batch_size=2,
            gradient_accumulation_steps=4,
            warmup_steps=5,
            num_train_epochs=args.epochs,
            learning_rate=2e-4,
            logging_steps=5,
            output_dir="botfather_clone_outputs",
            optim="adamw_8bit",
            seed=42,
        ),
    )
    trainer.train()

    model.save_pretrained("botfather_clone_lora")
    tokenizer.save_pretrained("botfather_clone_lora")
    model.save_pretrained_gguf("botfather_clone_gguf", tokenizer, quantization_method="q4_k_m")
    print("Done! Load ./botfather_clone_gguf into Ollama or your Android GGUF runner.")


if __name__ == "__main__":
    main()
'''


def build_local_mesh_agent_script() -> str:
    """Generate a strictly local-only private file/photo search daemon for Tailscale/WireGuard peers."""
    return '''"""Botfather Mafia — Strictly Local-Only Private Device Mesh Daemon (Phase 2 Starter).

Privacy Guarantee:
  - Runs strictly on your own Windows PC or Mac.
  - Makes ZERO outbound internet calls and NEVER uploads family photos or personal documents to the cloud.
  - Binds to localhost (127.0.0.1) or your private Tailscale IP (100.x.y.z) only, protected by a shared secret token.

Usage:
  pip install fastapi uvicorn
  export MESH_SHARED_TOKEN="replace-with-long-random-secret"
  export MESH_ROOT_DIR="$HOME/Documents"
  python local_mesh_agent.py --host 127.0.0.1 --port 8765
"""

from __future__ import annotations

import argparse
import os
import secrets
from pathlib import Path
from typing import Any

from fastapi import Depends, FastAPI, Header, HTTPException
import uvicorn

app = FastAPI(title="Botfather Private Local Device Node", docs_url=None, redoc_url=None)

ROOT_DIR = Path(os.environ.get("MESH_ROOT_DIR", str(Path.home() / "Documents"))).expanduser().resolve()
SHARED_TOKEN = os.environ.get("MESH_SHARED_TOKEN", "").strip()


def require_mesh_token(authorization: str | None = Header(default=None)) -> None:
    if not SHARED_TOKEN:
        raise HTTPException(status_code=503, detail="MESH_SHARED_TOKEN is not configured.")
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(status_code=401, detail="Missing bearer token.")
    candidate = authorization[7:].strip()
    if not secrets.compare_digest(candidate, SHARED_TOKEN):
        raise HTTPException(status_code=403, detail="Invalid device mesh token.")


@app.get("/health")
def health() -> dict[str, str]:
    return {"status": "ok", "mode": "local-only"}


@app.get("/search", dependencies=[Depends(require_mesh_token)])
def search_local_files(q: str, limit: int = 25) -> dict[str, Any]:
    needle = q.strip().lower()
    if not needle:
        raise HTTPException(status_code=400, detail="Query `q` cannot be empty.")
    matches: list[dict[str, Any]] = []
    if not ROOT_DIR.exists():
        return {"root": str(ROOT_DIR), "matches": []}

    for path in ROOT_DIR.rglob("*"):
        if len(matches) >= max(1, min(limit, 100)):
            break
        if path.is_file() and needle in path.name.lower():
            try:
                rel = str(path.relative_to(ROOT_DIR))
                stat = path.stat()
                matches.append({"path": rel, "bytes": stat.st_size})
            except OSError:
                continue
    return {"root": str(ROOT_DIR), "query": q, "matches": matches}


def main() -> None:
    parser = argparse.ArgumentParser(description="Run Botfather private local-only device node.")
    parser.add_argument("--host", default="127.0.0.1", help="Bind to 127.0.0.1 or your private Tailscale IP")
    parser.add_argument("--port", type=int, default=8765)
    args = parser.parse_args()
    if args.host == "0.0.0.0":
        raise SystemExit("Refusing to bind 0.0.0.0 — bind strictly to 127.0.0.1 or your private Tailscale/WireGuard IP.")
    uvicorn.run(app, host=args.host, port=args.port)


if __name__ == "__main__":
    main()
'''
