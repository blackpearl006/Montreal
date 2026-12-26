import { describe, expect, it } from 'vitest';
import {
  classifyScreenClass,
  deriveViewportProfile,
} from '../useViewportProfile';

describe('classifyScreenClass', () => {
  it('classifies all 6 canonical Montreal Pulse screen dimensions', () => {
    expect(classifyScreenClass(375, 667)).toBe('compact-portrait');
    expect(classifyScreenClass(390, 844)).toBe('phone-portrait');
    expect(classifyScreenClass(844, 390)).toBe('phone-landscape');
    expect(classifyScreenClass(768, 1024)).toBe('tablet');
    expect(classifyScreenClass(1440, 900)).toBe('laptop');
    expect(classifyScreenClass(3440, 1440)).toBe('ultrawide');
  });
});

describe('deriveViewportProfile', () => {
  it('derives compact-portrait profile for 375x667 iPhone SE', () => {
    const profile = deriveViewportProfile({
      width: 375,
      height: 667,
      hasCoarsePointer: true,
      hasKeyboardUsed: false,
    });

    expect(profile.screenClass).toBe('compact-portrait');
    expect(profile.isPhone).toBe(true);
    expect(profile.hasTouch).toBe(true);
    expect(profile.showTouchControls).toBe(true);
    expect(profile.isCompactTopBar).toBe(true);
    expect(profile.showTopPlacesStrip).toBe(true);
    expect(profile.minimapPx).toBe(64);
    expect(profile.maxHudWidthPx).toBe(375);
  });

  it('derives phone-portrait profile for 390x844 iPhone Pro Portrait', () => {
    const profile = deriveViewportProfile({
      width: 390,
      height: 844,
      hasCoarsePointer: true,
      hasKeyboardUsed: false,
    });

    expect(profile.screenClass).toBe('phone-portrait');
    expect(profile.isPhone).toBe(true);
    expect(profile.showTouchControls).toBe(true);
    expect(profile.isCompactTopBar).toBe(true);
    expect(profile.showTopPlacesStrip).toBe(true);
    expect(profile.minimapPx).toBe(72);
    expect(profile.maxHudWidthPx).toBe(390);
  });

  it('retains showTouchControls: true on 844x390 iPhone Landscape', () => {
    const touchProfile = deriveViewportProfile({
      width: 844,
      height: 390,
      hasCoarsePointer: true,
      hasKeyboardUsed: false,
    });
    expect(touchProfile.screenClass).toBe('phone-landscape');
    expect(touchProfile.isPhone).toBe(true);
    expect(touchProfile.showTouchControls).toBe(true);
    expect(touchProfile.isCompactTopBar).toBe(true);
    expect(touchProfile.showTopPlacesStrip).toBe(false);
    expect(touchProfile.minimapPx).toBe(56);

    // Even if keyboard event fired or coarse pointer is emulated off on initial load
    const touchPlusKey = deriveViewportProfile({
      width: 844,
      height: 390,
      hasCoarsePointer: true,
      hasKeyboardUsed: true,
    });
    expect(touchPlusKey.showTouchControls).toBe(true);

    const fineLandscapePhone = deriveViewportProfile({
      width: 844,
      height: 390,
      hasCoarsePointer: false,
      hasKeyboardUsed: false,
    });
    expect(fineLandscapePhone.showTouchControls).toBe(true);
  });

  it('derives tablet profile for 768x1024 iPad Portrait and auto-collapses on Magic Keyboard', () => {
    const touchTablet = deriveViewportProfile({
      width: 768,
      height: 1024,
      hasCoarsePointer: true,
      hasKeyboardUsed: false,
    });

    expect(touchTablet.screenClass).toBe('tablet');
    expect(touchTablet.isPhone).toBe(false);
    expect(touchTablet.hasTouch).toBe(true);
    expect(touchTablet.showTouchControls).toBe(true);
    expect(touchTablet.isCompactTopBar).toBe(true);
    expect(touchTablet.showTopPlacesStrip).toBe(false);
    expect(touchTablet.minimapPx).toBe(88);
    expect(touchTablet.maxHudWidthPx).toBe(768);

    // iPad Magic Keyboard: typing WASD/arrows collapses touch controls
    const magicKeyboardPortrait = deriveViewportProfile({
      width: 768,
      height: 1024,
      hasCoarsePointer: true,
      hasKeyboardUsed: true,
    });
    expect(magicKeyboardPortrait.screenClass).toBe('tablet');
    expect(magicKeyboardPortrait.showTouchControls).toBe(false);

    const magicKeyboardLandscape = deriveViewportProfile({
      width: 1024,
      height: 768,
      hasCoarsePointer: true,
      hasKeyboardUsed: true,
    });
    expect(magicKeyboardLandscape.screenClass).toBe('tablet');
    expect(magicKeyboardLandscape.showTouchControls).toBe(false);

    // Landscape 1024x768 without coarse pointer falls back to laptop layout
    const narrowDesktop = deriveViewportProfile({
      width: 1024,
      height: 768,
      hasCoarsePointer: false,
      hasKeyboardUsed: false,
    });
    expect(narrowDesktop.screenClass).toBe('laptop');
    expect(narrowDesktop.showTouchControls).toBe(false);
  });

  it('derives laptop profile for 1440x900', () => {
    const profile = deriveViewportProfile({
      width: 1440,
      height: 900,
      hasCoarsePointer: false,
      hasKeyboardUsed: false,
    });

    expect(profile.screenClass).toBe('laptop');
    expect(profile.isPhone).toBe(false);
    expect(profile.hasTouch).toBe(false);
    expect(profile.showTouchControls).toBe(false);
    expect(profile.isCompactTopBar).toBe(false);
    expect(profile.showTopPlacesStrip).toBe(false);
    expect(profile.minimapPx).toBe(104);
    expect(profile.maxHudWidthPx).toBe(1440);
  });

  it('derives ultrawide profile for 3440x1440 with capped HUD width', () => {
    const profile = deriveViewportProfile({
      width: 3440,
      height: 1440,
      hasCoarsePointer: false,
      hasKeyboardUsed: false,
    });

    expect(profile.screenClass).toBe('ultrawide');
    expect(profile.isPhone).toBe(false);
    expect(profile.showTouchControls).toBe(false);
    expect(profile.isCompactTopBar).toBe(false);
    expect(profile.showTopPlacesStrip).toBe(false);
    expect(profile.minimapPx).toBe(112);
    expect(profile.maxHudWidthPx).toBe(1600);
  });
});
