# Prompt: Implement Recovery Score in analytics.py

Copy this into your coding agent (Claude Code or similar), run it as its own phase after the pace-zone work is done.

```
Add a recovery score function to backend/analytics.py. This runs daily and produces a 
0-100 readiness score from HRV, resting heart rate, and training form (TSB).

STEP 1 — Data availability check (do this first, before any calculation):
- Query the user_profile / daily_metrics table for the trailing 7 days of data 
  (today plus the previous 6 days)
- Check three things independently:
  a) Do we have at least 7 days of HRV (rMSSD) readings in that window?
  b) Do we have at least 7 days of resting HR readings in that window?
  c) Do we have today's TSB value computed (requires CTL/ATL to already exist for today)?
- If HRV history is incomplete: return a response with 
  status: "insufficient_hrv_data", days_available: <count>, days_needed: 7, 
  and score: null for the HRV component
- If RHR history is incomplete: same pattern, status: "insufficient_rhr_data"
- If TSB isn't available yet: status: "insufficient_training_history"
- If ANY of the three are missing, the overall composite Recovery score must be null — 
  do not compute a partial/fake composite. Return whichever sub-scores ARE available 
  (so the frontend can still show "HRV: 82, RHR: building baseline, Form: 66" rather 
  than hiding everything)
- Only proceed to Step 2 if all three data requirements are met

STEP 2 — Calculate the three component scores:

HRV score:
- Log-transform each of the trailing 7 days of rMSSD: LnRMSSD = ln(rMSSD_ms)
- baseline_mean = mean of the 7 LnRMSSD values
- baseline_sd = standard deviation of the 7 LnRMSSD values
- If baseline_sd is 0 (no variation, edge case with very little real data), treat 
  Score_HRV as 50 (neutral) rather than dividing by zero
- z = (LnRMSSD_today - baseline_mean) / baseline_sd
- Score_HRV = clamp(0, 100, 50 + z * 15)

RHR score:
- baseline_mean_rhr = mean of trailing 7-day resting HR
- baseline_sd_rhr = standard deviation of trailing 7-day resting HR
- Same zero-sd guard as above
- z = (baseline_mean_rhr - RHR_today) / baseline_sd_rhr   [note: inverted, since 
  lower RHR than baseline is good]
- Score_RHR = clamp(0, 100, 50 + z * 15)

Form score:
- Uses today's TSB (already computed by the existing CTL/ATL/TSB function)
- Score_Form = clamp(0, 100, 50 + (TSB * 2))

STEP 3 — Composite:
- Recovery = 0.35 * Score_HRV + 0.25 * Score_RHR + 0.40 * Score_Form
- Round to nearest integer

STEP 4 — Return shape:
Return a structured object, not just a number, so the frontend can show the breakdown:
{
  "recovery": 75 | null,
  "status": "ok" | "insufficient_hrv_data" | "insufficient_rhr_data" | "insufficient_training_history",
  "components": {
    "hrv": { "score": 82, "value_today": 68, "baseline_mean": 60.2 },
    "rhr": { "score": 80, "value_today": 46, "baseline_mean": 49.1 },
    "form": { "score": 66, "tsb_today": 8.2 }
  },
  "days_of_hrv_data": 12,
  "days_of_rhr_data": 12
}

Write unit tests covering: full data available (normal case), fewer than 7 days of HRV 
data (should return insufficient_hrv_data with null composite), zero standard deviation 
edge case, and TSB missing because CTL/ATL haven't been computed yet for a brand new user.
```
