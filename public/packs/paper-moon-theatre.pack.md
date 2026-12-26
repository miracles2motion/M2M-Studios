---
packVersion: '1.0'
id: paper-moon-theatre
name: Paper Moon Theatre
revision: 1
dimensionProfile: 2d+3d
description: 'A midnight paper-theatre universe: moon-phase diagrams, marquee cards and brass telescopes under a BLUE_MOON sky.'
includes:
  skill: true
  assets:
    - vector/moon_phases
    - component/marquee_card
    - prop3d/brass_telescope
    - environment/midnight_stage
---

# M2M Pack: Paper Moon Theatre

## 1. Director's Skill Rules & Look-Dev Lock

- **3D Look-Dev:** toneMapping: "neutral", lightingRig: "macroKeyLight", envPreset: "warmEditorial", floorMode: "shadowCatcher", postFx.ssao: 0.
- **Palette:** surface #0B1026, accent #22D3EE, ink #F5F6FA.
- **Anti-Slop Bans:** Never grade BLUE_MOON beats warm; Portal disc stays behind the proscenium arch.

## 2. Asset Control Catalog (Use `assetRef` — Never Duplicate Geometry)

- `paper-moon-theatre/vector/moon_phases` (**vector**): Five-disc lunar cycle diagram; the lit disc sweeps its phases.
  - `partOverrides`: `moon_disc`, `orbit_ring`
- `paper-moon-theatre/component/marquee_card` (**component**): NOW SHOWING title card with show name + time slots.
  - `slots`: `showTitle`, `showTime`
- `paper-moon-theatre/prop3d/brass_telescope` (**prop3d**): Theatre balcony telescope; tilt is beat-tunable.
  - `paramValues`: `tiltDeg` (-25)
- `paper-moon-theatre/environment/midnight_stage` (**environment**): BLUE_MOON proscenium backdrop with a seeded portal disc.

## 3. Film Usage (assetRef)

```json
{
  "packDependencies": [
    {
      "packId": "paper-moon-theatre",
      "minRevision": 1,
      "packName": "Paper Moon Theatre"
    }
  ],
  "beats": [
    {
      "id": "beat-1",
      "durationSec": 4,
      "layers": [
        {
          "id": "b1-hero",
          "kind": "model3d",
          "x": 50,
          "y": 50,
          "widthPct": 60,
          "assetRef": "paper-moon-theatre/vector/moon_phases",
          "assetOverrides": {
            "pose": "idle"
          }
        }
      ]
    }
  ]
}
```

_Reference any catalog asset as `<packId>/<kind>/<assetId>` (e.g. `paper-moon-theatre/vector/moon_phases`) and store only `assetOverrides` per beat. Never copy asset geometry into a film._

<!-- ===== M2M MACHINE SOURCE OF TRUTH (STRIPPED IN LEAN DIRECTOR VIEW) ===== -->

```json m2m-skill
{
  "skillVersion": "3.0",
  "id": "paper-moon-theatre",
  "palette": {
    "surface": "#0B1026",
    "accent": "#22D3EE",
    "ink": "#F5F6FA"
  },
  "lookDev3d": {
    "toneMapping": "neutral",
    "exposure": 0.9,
    "lightingRig": "macroKeyLight",
    "envPreset": "warmEditorial",
    "floorMode": "shadowCatcher",
    "postFxDefaults": {
      "ssao": 0
    }
  },
  "antiSlopBans": [
    "Never grade BLUE_MOON beats warm",
    "Portal disc stays behind the proscenium arch"
  ]
}
```

```json m2m-asset:vector:moon_phases
{
  "id": "moon_phases",
  "name": "Moon Phases",
  "description": "Five-disc lunar cycle diagram; the lit disc sweeps its phases.",
  "tags": [],
  "revision": 1,
  "kind": "vector",
  "viewBox": "0 0 1000 400",
  "aspectRatio": 2.5,
  "animatableParts": [
    {
      "partId": "moon_disc",
      "label": "Lit moon disc",
      "animatableChannels": [
        "x",
        "opacity",
        "vectorTrimEnd"
      ]
    },
    {
      "partId": "orbit_ring",
      "label": "Orbit ring",
      "animatableChannels": [
        "rotationDeg"
      ]
    }
  ],
  "layers": [
    {
      "id": "orbit_ring",
      "kind": "shape",
      "name": "Orbit ring",
      "shapeKind": "circleOrb",
      "x": 50,
      "y": 50,
      "z": 8,
      "widthPct": 70,
      "colorTone": "secondary"
    },
    {
      "id": "moon_disc",
      "kind": "shape",
      "name": "Lit moon disc",
      "shapeKind": "circleOrb",
      "x": 32,
      "y": 50,
      "z": 10,
      "widthPct": 14,
      "colorTone": "accent"
    },
    {
      "id": "star_a",
      "kind": "shape",
      "name": "Star A",
      "shapeKind": "circleOrb",
      "x": 18,
      "y": 24,
      "z": 9,
      "widthPct": 4,
      "colorTone": "primary"
    },
    {
      "id": "star_b",
      "kind": "shape",
      "name": "Star B",
      "shapeKind": "circleOrb",
      "x": 82,
      "y": 30,
      "z": 9,
      "widthPct": 4,
      "colorTone": "primary"
    }
  ]
}
```

```json m2m-asset:component:marquee_card
{
  "id": "marquee_card",
  "name": "Marquee Card",
  "description": "NOW SHOWING title card with show name + time slots.",
  "tags": [],
  "revision": 1,
  "kind": "component",
  "category": "card",
  "slots": [
    "showTitle",
    "showTime"
  ],
  "layers": [
    {
      "id": "showTitle",
      "kind": "text",
      "name": "Show title",
      "text": "The Paper Moon",
      "textRole": "title",
      "x": 50,
      "y": 38,
      "z": 20,
      "widthPct": 60,
      "align": "center",
      "fontSizeMu": 8,
      "fontWeight": 800,
      "colorTone": "accent"
    },
    {
      "id": "showTime",
      "kind": "text",
      "name": "Show time",
      "text": "Tonight · one night only",
      "x": 50,
      "y": 52,
      "z": 20,
      "widthPct": 50,
      "align": "center",
      "fontSizeMu": 3.6,
      "fontWeight": 400,
      "colorTone": "secondary"
    }
  ]
}
```

```json m2m-asset:prop3d:brass_telescope
{
  "id": "brass_telescope",
  "name": "Brass Telescope",
  "description": "Theatre balcony telescope; tilt is beat-tunable.",
  "tags": [],
  "revision": 1,
  "kind": "prop3d",
  "sourceKind": "parametricScript",
  "parametricScript": "tube = box(0.55, 3.2, 0.55) | rot(0, 0, {{tiltDeg}}) | move(0, 1.6, 0) | mat(\"brass\")\neyepiece = box(0.26, 0.5, 0.26) | rot(0, 0, {{tiltDeg}}) | move(-0.6, 0.9, 0) | mat(\"brass\")\ntripod = box(0.9, 1.4, 0.9) | move(0, 0.7, 0) | mat(\"iron\")",
  "exposedParams": [
    {
      "name": "tiltDeg",
      "label": "Tube tilt",
      "defaultValue": -25,
      "min": -60,
      "max": 10,
      "step": 1
    }
  ],
  "material3d": "brushedMetal"
}
```

```json m2m-asset:environment:midnight_stage
{
  "id": "midnight_stage",
  "name": "Midnight Stage",
  "description": "BLUE_MOON proscenium backdrop with a seeded portal disc.",
  "tags": [],
  "revision": 1,
  "kind": "environment",
  "background": {
    "preset": "volumetricGodRays",
    "customBgColor": "#0B1026"
  },
  "inkShortProfile": {
    "palette": "BLUE_MOON",
    "outlineInkHex": "#0B0B0B",
    "outlineThickness": 0.006,
    "preserveFlatColor": true,
    "rimStrength": 0.35,
    "rimPower": 3.8,
    "edgeLow": 0.68,
    "edgeHigh": 0.84,
    "darkScale": 0.68,
    "toonSteps": 3,
    "atmosphere": {
      "rain": {
        "enabled": false,
        "count": 300,
        "speed": 16,
        "slantX": -0.14,
        "colorHex": "#BAE6FD",
        "opacity": 0.25,
        "seed": 101
      },
      "portalDisc": {
        "enabled": true,
        "pos": [
          -24,
          5.5,
          0
        ],
        "radius": 8,
        "accentHex": "#22D3EE",
        "secondaryHex": "#6366F1",
        "shards": 12,
        "seed": 404
      }
    },
    "targetLufs": -16
  }
}
```
