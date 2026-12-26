---
packVersion: '1.0'
id: sunlit-oasis-adventure
name: Sunlit Oasis Adventure
revision: 2
dimensionProfile: 2d+3d
description: 'Warm low-poly expedition universe: a fox courier, a guide in a cream tunic, and a golden courtyard.'
includes:
  skill: true
  assets:
    - group3d/fox-courier
    - char3d/sana_the_guide
    - cutout/palm_companion
    - component/quest_hud_card
    - environment/oasis_courtyard
---

# M2M Pack: Sunlit Oasis Adventure

## 1. Director's Skill Rules & Look-Dev Lock

- **3D Look-Dev:** toneMapping: "neutral", lightingRig: "macroKeyLight", envPreset: "warmEditorial", floorMode: "shadowCatcher", postFx.ssao: 0.
- **Palette:** surface #F5F2EB, accent #C9463E, ink #22303C.
- **Camera Grammar:** `ORBIT`, `LOW_HERO_SYMMETRIC` (32mm–54mm).
- **Anti-Slop Bans:** Never enable legacy SSAO over matte faces; No neutral-cool grade on GOLDEN_SUN beats.

## 2. Asset Control Catalog (Use `assetRef` — Never Duplicate Geometry)

- `sunlit-oasis-adventure/group3d/fox-courier` (**group3d**, 4 parts): Hooded fox courier with a satchel of sealed letters.
  - `colorSlots`: `cloakColor` (#C9463E)
  - `surfaceVariants`: `face` (`determined` | `smirk`)
  - `accessories`: `satchel` (`true`)
  - `posePresets`: `stride`
- `sunlit-oasis-adventure/char3d/sana_the_guide` (**char3d**): Expedition guide in a cream tunic with a red sash; walks a distance-locked gait.
  - `expression`: `neutral` | `focused` | `smirk` | `glow`
- `sunlit-oasis-adventure/cutout/palm_companion` (**cutout**): Paper cut-out palm sidekick with a painted shadow and warm rim.
- `sunlit-oasis-adventure/component/quest_hud_card` (**component**): Bottom-corner quest ticker card with title + quest slots.
  - `slots`: `title`, `quest`
- `sunlit-oasis-adventure/environment/oasis_courtyard` (**environment**): Golden-hour courtyard backdrop with drifting motes and shallow puddles.

## 3. Film Usage (assetRef)

```json
{
  "packDependencies": [
    {
      "packId": "sunlit-oasis-adventure",
      "minRevision": 2,
      "packName": "Sunlit Oasis Adventure"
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
          "assetRef": "sunlit-oasis-adventure/group3d/fox-courier",
          "assetOverrides": {
            "pose": "idle"
          }
        }
      ]
    }
  ]
}
```

_Reference any catalog asset as `<packId>/<kind>/<assetId>` (e.g. `sunlit-oasis-adventure/group3d/fox-courier`) and store only `assetOverrides` per beat. Never copy asset geometry into a film._

<!-- ===== M2M MACHINE SOURCE OF TRUTH (STRIPPED IN LEAN DIRECTOR VIEW) ===== -->

```json m2m-skill
{
  "skillVersion": "3.0",
  "id": "sunlit-oasis-adventure",
  "palette": {
    "surface": "#F5F2EB",
    "accent": "#C9463E",
    "ink": "#22303C"
  },
  "lookDev3d": {
    "toneMapping": "neutral",
    "lightingRig": "macroKeyLight",
    "envPreset": "warmEditorial",
    "floorMode": "shadowCatcher",
    "postFxDefaults": {
      "ssao": 0
    }
  },
  "cameraGrammar": {
    "allowedMovePresets": [
      "ORBIT",
      "LOW_HERO_SYMMETRIC"
    ],
    "focalLengthRangeMm": [
      32,
      54
    ]
  },
  "antiSlopBans": [
    "Never enable legacy SSAO over matte faces",
    "No neutral-cool grade on GOLDEN_SUN beats"
  ]
}
```

```json m2m-asset:group3d:fox-courier
{
  "id": "fox-courier",
  "name": "Fox Courier",
  "description": "Hooded fox courier with a satchel of sealed letters.",
  "tags": [],
  "revision": 1,
  "colorSlots": [
    {
      "slotId": "cloakColor",
      "label": "Cloak",
      "mode": "pinned",
      "value": "#C9463E",
      "targetPartIds": [
        "torso_core"
      ]
    }
  ],
  "kind": "group3d",
  "defaultMaterial3d": "pixarSoftClay",
  "parts3d": [
    {
      "id": "torso_core",
      "kind": "Primitive3D",
      "scale": [
        1,
        1.4,
        1
      ],
      "primitiveShape": "capsule",
      "geometrySegments": 16,
      "primitiveColor": "#C9463E"
    },
    {
      "id": "ear_l",
      "kind": "Primitive3D",
      "position": [
        -0.3,
        1.5,
        0
      ],
      "scale": [
        0.45,
        1.1,
        0.45
      ],
      "primitiveShape": "cylinder",
      "geometrySegments": 12,
      "primitiveColor": "#8A3324"
    },
    {
      "id": "ear_r",
      "kind": "Primitive3D",
      "position": [
        0.3,
        1.5,
        0
      ],
      "scale": [
        0.45,
        1.1,
        0.45
      ],
      "primitiveShape": "cylinder",
      "geometrySegments": 12,
      "primitiveColor": "#8A3324"
    },
    {
      "id": "satchel",
      "kind": "Primitive3D",
      "position": [
        0.85,
        0.1,
        0.2
      ],
      "scale": [
        0.6,
        0.7,
        0.4
      ],
      "primitiveShape": "roundedCube",
      "geometrySegments": 12,
      "primitiveColor": "#7A4A21"
    }
  ],
  "surfaceVariants": [
    {
      "variantGroupId": "face",
      "label": "Face",
      "targetPartId": "torso_core",
      "defaultVariant": "determined",
      "variants": {
        "determined": {
          "resolution": 512,
          "albedoSvg": "<svg viewBox=\"0 0 100 100\"><path d=\"M28 44 L44 40\" stroke=\"#171310\" stroke-width=\"5\"/><path d=\"M72 44 L56 40\" stroke=\"#171310\" stroke-width=\"5\"/><circle cx=\"38\" cy=\"52\" r=\"5\" fill=\"#171310\"/><circle cx=\"62\" cy=\"52\" r=\"5\" fill=\"#171310\"/></svg>"
        },
        "smirk": {
          "resolution": 512,
          "albedoSvg": "<svg viewBox=\"0 0 100 100\"><circle cx=\"38\" cy=\"50\" r=\"5\" fill=\"#171310\"/><circle cx=\"62\" cy=\"50\" r=\"5\" fill=\"#171310\"/><path d=\"M44 70 Q56 76 64 66\" stroke=\"#171310\" stroke-width=\"4\" fill=\"none\"/></svg>"
        }
      }
    }
  ],
  "accessoryToggles": [
    {
      "accessoryId": "satchel",
      "label": "Letter satchel",
      "rootPartIds": [
        "satchel"
      ],
      "defaultVisible": true
    }
  ],
  "exposedPivots": [],
  "posePresets": [
    {
      "poseId": "stride",
      "label": "Stride",
      "pivots": {}
    }
  ],
  "supportsExplode": false
}
```

```json m2m-asset:char3d:sana_the_guide
{
  "id": "sana_the_guide",
  "name": "Sana the Guide",
  "description": "Expedition guide in a cream tunic with a red sash; walks a distance-locked gait.",
  "tags": [],
  "revision": 1,
  "kind": "char3d",
  "rig": {
    "seed": 7,
    "proportions": {
      "height": 1.72,
      "heads": 7.1,
      "shoulderWidth": 0.4,
      "chestDepth": 0.23,
      "waistWidth": 0.29,
      "hipWidth": 0.3,
      "torsoLen": 0.56,
      "legLen": 0.96,
      "armLen": 0.72,
      "headSize": 0.23
    },
    "hair": {
      "style": "bob",
      "colorHex": "#2A2118",
      "highlightHex": "#8A5A2B",
      "spikes": 18
    },
    "outfit": {
      "style": "tunic",
      "shirtColorHex": "#F5E6D3",
      "pantsColorHex": "#5A4632",
      "bootColorHex": "#3A2A1A",
      "trimColorHex": "#C9463E",
      "highCollar": false,
      "coatTails": false
    },
    "locomotion": {
      "startPos": [
        -1.6,
        0,
        0
      ],
      "endPos": [
        1.6,
        0,
        0
      ],
      "speedMps": 0.9,
      "facing": [
        1,
        0,
        0
      ],
      "strideLengthRatio": 0.55,
      "pelvisBobAmp": 0.03,
      "headLagRad": -0.55,
      "coatBillowGain": 1,
      "idleBreathHz": 0.22
    }
  },
  "face": {
    "eyePartId": "eyesPart",
    "mouthPartId": "mouthPart",
    "blinkIntervalSec": 2.6,
    "audioLipSync": true,
    "style": "animeSharp",
    "skinColor": "#C68642",
    "eyeColor": "#22303C",
    "browColor": "#2A2118",
    "freckles": true,
    "defaultExpression": "focused"
  },
  "exposedExpressions": [
    "neutral",
    "focused",
    "smirk",
    "glow"
  ]
}
```

```json m2m-asset:cutout:palm_companion
{
  "id": "palm_companion",
  "name": "Palm Companion",
  "description": "Paper cut-out palm sidekick with a painted shadow and warm rim.",
  "tags": [],
  "revision": 1,
  "kind": "cutout",
  "rig": {
    "height": 2.2,
    "facing": [
      1,
      0,
      0
    ],
    "overheadSwapDeg": 58,
    "tiltStartDeg": 24,
    "shadowColorHex": "#7A4A21",
    "rimTintHex": "#FFD9A0",
    "svgRasterSizePx": 512,
    "proceduralFallback": true
  },
  "face": {
    "eyePartId": "eyesPart",
    "mouthPartId": "mouthPart",
    "blinkIntervalSec": 2.6,
    "audioLipSync": true,
    "style": "animeSharp",
    "skinColor": "#E8B27A",
    "eyeColor": "#22303C",
    "blush": true,
    "defaultExpression": "smirk"
  }
}
```

```json m2m-asset:component:quest_hud_card
{
  "id": "quest_hud_card",
  "name": "Quest HUD Card",
  "description": "Bottom-corner quest ticker card with title + quest slots.",
  "tags": [],
  "revision": 1,
  "kind": "component",
  "category": "hud",
  "slots": [
    "title",
    "quest"
  ],
  "layers": [
    {
      "id": "title",
      "kind": "text",
      "name": "Quest title",
      "text": "New quest",
      "textRole": "subtitle",
      "x": 18,
      "y": 82,
      "z": 20,
      "widthPct": 34,
      "align": "left",
      "fontSizeMu": 4.2,
      "fontWeight": 700,
      "colorTone": "primary"
    },
    {
      "id": "quest",
      "kind": "text",
      "name": "Quest line",
      "text": "Deliver the sealed letters to the oasis gate.",
      "x": 18,
      "y": 87,
      "z": 20,
      "widthPct": 34,
      "align": "left",
      "fontSizeMu": 3.2,
      "fontWeight": 400,
      "colorTone": "secondary"
    },
    {
      "id": "card_back",
      "kind": "shape",
      "name": "Card back",
      "shapeKind": "frameBox",
      "x": 18,
      "y": 85,
      "z": 9,
      "widthPct": 38,
      "colorTone": "accent"
    }
  ]
}
```

```json m2m-asset:environment:oasis_courtyard
{
  "id": "oasis_courtyard",
  "name": "Oasis Courtyard",
  "description": "Golden-hour courtyard backdrop with drifting motes and shallow puddles.",
  "tags": [],
  "revision": 1,
  "kind": "environment",
  "background": {
    "preset": "volumetricGodRays",
    "customBgColor": "#EFCD8F"
  },
  "inkShortProfile": {
    "palette": "GOLDEN_SUN",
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
      "motes": {
        "enabled": true,
        "count": 120,
        "driftSpeed": 0.65,
        "colorHex": "#22D3EE",
        "opacity": 0.5,
        "seed": 202
      },
      "puddles": {
        "enabled": true,
        "count": 6,
        "reflectTintHex": "#0EA5E9",
        "opacity": 0.4,
        "seed": 505
      }
    },
    "targetLufs": -16
  },
  "backdropLayers": [
    {
      "id": "dune_back",
      "kind": "shape",
      "name": "Far dune",
      "shapeKind": "circleOrb",
      "x": 50,
      "y": 78,
      "z": 2,
      "widthPct": 120,
      "colorTone": "secondary"
    }
  ]
}
```
