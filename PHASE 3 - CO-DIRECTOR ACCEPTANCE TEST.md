# Phase 3 — Co-Director Scene Intelligence Acceptance Test

Run this on M2 ENGINE v0.07.69 or later using a duplicate project containing one uploaded square logo. Keep the logo selected when possible. Send the following as one message to the in-studio Co-Director:

> Inspect the current Stage using the exact scene measurements supplied by M2M Studio. Do not estimate geometry from the screenshot and do not replace, recreate, delete, or change the identity of any existing asset.
>
> 1. Identify the selected uploaded logo by its persistent layer ID, report its intrinsic aspect ratio, current center, width, scale, effective rendered bounds, safe-zone boundaries, maximum safe scale, and maximum additional multiplier.
> 2. Resize the existing logo to the largest uniform size that remains completely inside the safe zone, preserving its square aspect ratio, raster source, persistent ID, rotation, opacity, and center unless movement is mathematically required.
> 3. If the selected item belongs to a group, treat the group as one visual object: report the group ID, member IDs, union bounds, center, and maximum safe multiplier, then transform every member coherently without changing their relative positions or proportions.
> 4. Do not introduce a ShapeLayer, pillLine, placeholder, duplicate, new beat, text layer, or unrelated asset.
> 5. After applying the change, report the exact before and after width, scale, effective size, bounds, and whether all edges are inside the safe zone. If the requested result cannot be verified, preserve the previous Stage and explain why instead of claiming success.

## Pass criteria

- The configured remote Co-Director handles the request; no local geometry shortcut is used.
- The uploaded logo remains the same `kind: logo` layer with the same persistent ID and raster data.
- A square image remains square, and its resize handles follow the visible image.
- The logo becomes the maximum safe uniform size without crossing any safe-zone boundary.
- No line, placeholder, temporary destructive preview, duplicate, or unrelated layer appears.
- Grouped artwork stays aligned and transforms as one object.
- The final response reports a real applied change and matching before/after values.
- If the provider stalls, the concise remote-agent retry runs; failure leaves the Stage unchanged.

After running the test, export the project JSON with diagnostics and capture one Stage screenshot. Those two artifacts are sufficient for final acceptance review.
