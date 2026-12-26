---
packVersion: '1.0'
id: deskbot-studio
name: Deskbot Studio
revision: 1
dimensionProfile: 2d+3d
description: 'A friendly desk-robot universe: pinned-identity bots, gear backpacks and warm editorial light.'
includes:
  skill: true
  assets:
    - group3d/deskbot_mk1
    - prop3d/coffee_mug
    - vector/deskbot_logo
---

# M2M Pack: Deskbot Studio

## 1. Director's Skill Rules & Look-Dev Lock

- **3D Look-Dev:** toneMapping: "neutral", lightingRig: "macroKeyLight", envPreset: "warmEditorial", floorMode: "shadowCatcher", postFx.ssao: 0.
- **Palette:** surface #171310, accent #FF8A3D, ink #F5EFE6.
- **Camera Grammar:** `ORBIT`, `LOW_HERO_SYMMETRIC` (35mm–85mm).
- **Anti-Slop Bans:** Never enable legacy SSAO over matte faces; No floating props without a contact shadow.

## 2. Asset Control Catalog (Use `assetRef` — Never Duplicate Geometry)

- `deskbot-studio/group3d/deskbot_mk1` (**group3d**, 6 parts): A round desk robot with a spinning gear backpack.
  - `colorSlots`: `shell` (#FF8A3D), `glow` ({{palette.accent}})
  - `surfaceVariants`: `face` (`calm` | `grin`)
  - `accessories`: `hat` (`true`)
  - `posePresets`: `idle`, `wave`
  - `exposedPivots`: `antenna_pivot`
- `deskbot-studio/prop3d/coffee_mug` (**prop3d**): Desk companion mug; brew level and ceramic tint are beat-tunable.
  - `colorSlots`: `ceramicTint` (#C9463E)
  - `paramValues`: `brewHeight` (1.1)
- `deskbot-studio/vector/deskbot_logo` (**vector**): Flat brand mark: antenna disc over a rounded shell.
  - `partOverrides`: `antenna_disc`, `shell_disc`

## 3. Film Usage (assetRef)

```json
{
  "packDependencies": [
    {
      "packId": "deskbot-studio",
      "minRevision": 1,
      "packName": "Deskbot Studio"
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
          "assetRef": "deskbot-studio/group3d/deskbot_mk1",
          "assetOverrides": {
            "pose": "idle"
          }
        }
      ]
    }
  ]
}
```

_Reference any catalog asset as `<packId>/<kind>/<assetId>` (e.g. `deskbot-studio/group3d/deskbot_mk1`) and store only `assetOverrides` per beat. Never copy asset geometry into a film._

<!-- ===== M2M MACHINE SOURCE OF TRUTH (STRIPPED IN LEAN DIRECTOR VIEW) ===== -->

```json m2m-skill
{
  "skillVersion": "3.0",
  "id": "deskbot-studio",
  "palette": {
    "surface": "#171310",
    "accent": "#FF8A3D",
    "ink": "#F5EFE6"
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
      35,
      85
    ]
  },
  "antiSlopBans": [
    "Never enable legacy SSAO over matte faces",
    "No floating props without a contact shadow"
  ]
}
```

```json m2m-asset:group3d:deskbot_mk1
{
  "id": "deskbot_mk1",
  "name": "Deskbot Mk1",
  "description": "A round desk robot with a spinning gear backpack.",
  "tags": [
    "robot",
    "mascot"
  ],
  "revision": 1,
  "colorSlots": [
    {
      "slotId": "shell",
      "label": "Shell paint",
      "mode": "pinned",
      "value": "#FF8A3D",
      "targetPartIds": [
        "torso"
      ]
    },
    {
      "slotId": "glow",
      "label": "Status glow",
      "mode": "paletteToken",
      "value": "{{palette.accent}}",
      "targetPartIds": [
        "core_lamp"
      ]
    }
  ],
  "kind": "group3d",
  "defaultMaterial3d": "mattePaperCraft",
  "parts3d": [
    {
      "id": "torso",
      "kind": "Primitive3D",
      "scale": [
        1,
        1.1,
        1
      ],
      "primitiveShape": "sphere",
      "geometrySegments": 24,
      "primitiveColor": "#FF8A3D"
    },
    {
      "id": "gear",
      "kind": "Primitive3D",
      "position": [
        0,
        0.3,
        -0.9
      ],
      "primitiveShape": "torusKnot",
      "geometrySegments": 16,
      "primitiveColor": "#8A8F98"
    },
    {
      "id": "core_lamp",
      "kind": "Primitive3D",
      "position": [
        0,
        0.15,
        0.85
      ],
      "scale": [
        0.3,
        0.3,
        0.3
      ],
      "primitiveShape": "sphere",
      "geometrySegments": 12,
      "primitiveColor": "#FFD166"
    },
    {
      "id": "antenna_pivot",
      "kind": "Pivot3D",
      "position": [
        0,
        1.1,
        0
      ]
    },
    {
      "id": "antenna_tip",
      "parentPartId": "antenna_pivot",
      "kind": "Primitive3D",
      "position": [
        0,
        0.35,
        0
      ],
      "scale": [
        0.4,
        0.4,
        0.4
      ],
      "primitiveShape": "sphere",
      "geometrySegments": 8,
      "primitiveColor": "#22D3EE"
    },
    {
      "id": "hat_mesh",
      "parentPartId": "antenna_pivot",
      "kind": "Primitive3D",
      "position": [
        0.45,
        -0.35,
        0
      ],
      "scale": [
        0.7,
        0.5,
        0.7
      ],
      "primitiveShape": "cylinder",
      "geometrySegments": 16,
      "primitiveColor": "#2B3A67"
    }
  ],
  "surfaceVariants": [
    {
      "variantGroupId": "face",
      "label": "Face plate",
      "targetPartId": "torso",
      "defaultVariant": "calm",
      "variants": {
        "calm": {
          "resolution": 512,
          "albedoSvg": "<svg viewBox=\"0 0 100 100\"><circle cx=\"38\" cy=\"42\" r=\"7\" fill=\"#171310\"/><circle cx=\"62\" cy=\"42\" r=\"7\" fill=\"#171310\"/><path d=\"M42 68 Q50 74 58 68\" stroke=\"#171310\" stroke-width=\"4\" fill=\"none\"/></svg>"
        },
        "grin": {
          "resolution": 512,
          "albedoSvg": "<svg viewBox=\"0 0 100 100\"><circle cx=\"38\" cy=\"42\" r=\"7\" fill=\"#171310\"/><circle cx=\"62\" cy=\"42\" r=\"7\" fill=\"#171310\"/><path d=\"M38 64 Q50 80 62 64\" stroke=\"#171310\" stroke-width=\"4\" fill=\"none\"/></svg>"
        }
      }
    }
  ],
  "accessoryToggles": [
    {
      "accessoryId": "hat",
      "label": "Dunce cap",
      "rootPartIds": [
        "hat_mesh"
      ],
      "defaultVisible": true
    }
  ],
  "exposedPivots": [
    {
      "partId": "antenna_pivot",
      "label": "Antenna sweep"
    }
  ],
  "posePresets": [
    {
      "poseId": "idle",
      "label": "Idle",
      "pivots": {
        "antenna_pivot": {
          "rotation": [
            0,
            0,
            8
          ]
        }
      }
    },
    {
      "poseId": "wave",
      "label": "Wave",
      "pivots": {
        "antenna_pivot": {
          "rotation": [
            0,
            0,
            -40
          ]
        }
      }
    }
  ],
  "supportsExplode": true
}
```

```json m2m-asset:prop3d:coffee_mug
{
  "id": "coffee_mug",
  "name": "Coffee Mug",
  "description": "Desk companion mug; brew level and ceramic tint are beat-tunable.",
  "tags": [],
  "revision": 1,
  "colorSlots": [
    {
      "slotId": "ceramicTint",
      "label": "Ceramic tint",
      "mode": "pinned",
      "value": "#C9463E"
    }
  ],
  "kind": "prop3d",
  "sourceKind": "parametricScript",
  "parametricScript": "body = box(1.2, {{brewHeight}}, 1.2) | mat(\"ceramic\", tint={{ceramicTint}})\nrim = torus(0.7, 0.09) | move(0, {{brewHeight}}, 0) | mat(\"ceramic\", tint={{ceramicTint}})\nhandle = torus(0.45, 0.08) | move(0.75, {{brewHeight}}, 0) | rot(0, 0, 90) | mat(\"ceramic\", tint={{ceramicTint}})",
  "exposedParams": [
    {
      "name": "brewHeight",
      "label": "Brew height",
      "defaultValue": 1.1,
      "min": 0.3,
      "max": 1.8,
      "step": 0.05
    }
  ],
  "material3d": "frostedCeramic"
}
```

```json m2m-asset:vector:deskbot_logo
{
  "id": "deskbot_logo",
  "name": "Deskbot Logo",
  "description": "Flat brand mark: antenna disc over a rounded shell.",
  "tags": [],
  "revision": 1,
  "kind": "vector",
  "viewBox": "0 0 1000 1000",
  "aspectRatio": 1,
  "animatableParts": [
    {
      "partId": "antenna_disc",
      "label": "Antenna disc",
      "animatableChannels": [
        "rotationDeg",
        "opacity"
      ]
    },
    {
      "partId": "shell_disc",
      "label": "Shell disc",
      "animatableChannels": [
        "scale",
        "x"
      ]
    }
  ],
  "layers": [
    {
      "id": "shell_disc",
      "kind": "shape",
      "name": "Shell disc",
      "shapeKind": "circleOrb",
      "x": 50,
      "y": 58,
      "z": 10,
      "widthPct": 54,
      "colorTone": "accent"
    },
    {
      "id": "antenna_disc",
      "kind": "shape",
      "name": "Antenna disc",
      "shapeKind": "circleOrb",
      "x": 50,
      "y": 22,
      "z": 11,
      "widthPct": 12,
      "colorTone": "secondary"
    },
    {
      "id": "antenna_stem",
      "kind": "shape",
      "name": "Antenna stem",
      "shapeKind": "pillLine",
      "x": 50,
      "y": 36,
      "z": 10,
      "widthPct": 30,
      "rotationDeg": 90,
      "colorTone": "secondary"
    }
  ]
}
```
