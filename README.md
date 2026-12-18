# ROOMMATE

An Android launcher where a virtual human lives in a small 3D room on your home screen.

**Status: Phase 1 (visual prototype).** Implemented: Gradle Android project, HOME-intent launcher activity,
Three.js room in a WebView (furniture, lighting, day/night window), realistic MakeHuman character (CC0) with procedural walk/idle
animation and blinking, drag-to-orbit camera, 30 fps cap, render pause when the launcher is hidden,
validated JS<->Kotlin bridge, compact native clock.

## Build the APK (no Android Studio needed)
Push to `main` (or run the workflow manually) and download the `roommate-debug-apk` artifact from the
**Actions** tab (`.github/workflows/build.yml`). Then install it and choose Roommate as your Home app in
Android Settings > Apps > Default apps > Home app.

## Layout
- `app/src/main/java/com/roommate/app/MainActivity.kt` - launcher activity, WebView host, bridge, lifecycle
- `app/src/main/assets/room/` - Three.js app (`js/room.js` environment, `js/character.js` rig + animation, `js/main.js` loop/camera)
- `app/src/main/assets/characters/` - GLB character(s)

## Swapping the character
Put a rigged GLB in `assets/characters/`, then edit `CHARACTER` in `room/js/main.js` (url, bone names, remove `outfit`
if the model has its own textures). Clip names are mapped in `character.js` (`CLIP_ALIASES`).

See `THIRD_PARTY_NOTICES.md` for asset licences.
