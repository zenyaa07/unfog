# Evals

## Resolve

`python evals/run_resolve.py` grades the pairs in `resolve_pairs.jsonl` with the real `/resolve` logic.

## Tutor

`python evals/run_tutor.py` grades recorded explanations with the real `/tutor` audio grader and prints how often it agrees with your own verdict (target: at least 16 of 20).

Put recordings in `evals/tutor_answers/` (gitignored, recordings never leave your machine through git):

- `*.webm` or `*.wav` files, one spoken explanation each
- `labels.json` mapping each file name to its piece, source sentence and your verdict:

```json
{
  "01.webm": {
    "pieceLabel": "Hash chaining",
    "sourceSentence": "Each block stores the hash of the previous block.",
    "myVerdict": "understood"
  }
}
```

`myVerdict` is `understood`, `partly` or `not_yet`. Needs `GEMINI_API_KEY` in `.env`; without it, or without files, the script prints why and exits.
