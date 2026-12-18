# Blind Held-Out Live Evaluation Report

- **Provider:** Gemini (gemini-2.5-flash)
- **Cases:** 6 unseen cases (including 1 consistent-witness control)

| Case | Calls | Time | Expected (D/I/FP) | Reported (D/I/FP) | Control Clean? |
|---|---:|---:|---|---|---|
| Consistent Witness Control — Warehouse Inventory Audit | 0 | 0.0s | 0D / 0I / 2FP | 0D / 0I / 2FP | PASS (0 alarms) |
| Nightshift Delivery Alibi (Criminal) | 0 | 0.0s | 1D / 1I / 1FP | 0D / 2I / 3FP | — |
| Commercial Lease Finder's Fee (Contract Fraud) | 0 | 0.0s | 1D / 1I / 1FP | 1D / 1I / 1FP | — |
| Emergency Room Triage Delay (Medical Malpractice) | 1 | 3.1s | 2D / 0I / 1FP | 1D / 0I / 1FP | — |
| Press Brake Safety Guard (OSHA / Workplace Injury) | 3 | 10.9s | 1D / 1I / 1FP | 1D / 1I / 2FP | — |
| Autonomous Lidar Sensor Recall (Product Liability) | 3 | 10.2s | 2D / 0I / 1FP | 1D / 0I / 1FP | — |

## Summary Metrics

- **Real contradictions found (Recall):** 80% (8/10)
- **Reported findings that are real (Precision):** 89% (8/9)
- **False positives kept out of primary brief:** 100% (7/7)
- **Consistent-witness control false alarms:** 0
- **Direct vs. Inferential exact type accuracy:** 63% (5/8)
- **Average LLM calls per case:** 1.2 · **Average latency:** 4.0s
