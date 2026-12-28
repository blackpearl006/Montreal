## Summary
<!-- Describe what changed (new landmark, landscape fine-tune, shader/physics fix, etc.) -->

## Screenshots (if visual)
<!-- Attach desktop (1440×900) and/or mobile (390×844) before/after shots -->

## Verification
- [ ] `npx tsc --noEmit` passes with 0 errors
- [ ] `npm test` passes (all Vitest suites green)
- [ ] `npm run build` succeeds (`postfx-vendor` remains desktop-only lazy chunk)
- [ ] New buildings/plazas include solid `BuildingCollider` entries (cyclists cannot clip through walls)
- [ ] New landmarks include exclusion AABBs in `chunkBuffers.ts` and `scripts/build_lod2_chunks.py`

## Copyright & Open-Source Licensing Checklist
- [ ] All code contributions are original or permissively licensed (`MIT` / `BSD` / `Apache-2.0` / `CC0`)
- [ ] Any added photos, textures, HDRIs, audio, or 3D meshes are strictly `Public Domain`, `CC0`, or `CC BY 2.0/3.0/4.0` (NO copyrighted images, NO Google Street View/Apple Maps screenshots, NO `NC`/`ND`)
- [ ] Every third-party asset is credited in both `THIRD_PARTY_LICENSES.md` and `src/components/creditsData.ts`
- [ ] No secrets, `.env` files, or hardcoded local `/Users/...` paths
