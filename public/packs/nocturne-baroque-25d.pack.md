---
packVersion: '1.0'
id: nocturne-baroque-25d
name: Nocturne Baroque 2.5D
revision: 1
dimensionProfile: 2d
description: 'Living 2.5D flagship: a deformable baroque portrait rig with cel blink swaps, physics secondary motion and a nocturne window-lighting pass.'
includes:
  skill: true
  assets:
    - rig2d/baroque-portrait
    - rig2d/pear-still-life
    - vector/moon-medallion
---

# M2M Pack: Nocturne Baroque 2.5D

## 1. Director's Skill Rules & Look-Dev Lock

- **Medium lock:** cel-shaded 2.5D — flat fills, ink-protect dark linework (#0C0815), one soft window key. No gradients on skin.
- **Palette:** plum shadow #2D1E4A, warm key #FFE8DC, dress plum #3E2A4E, gold trim #C9973F.
- **Rig grammar:** drive `angleX`/`angleY` for head turns (XY pad semantics); blink + mouth bind automatically via `faceRig` when the layer carries word timings; hair/earring sway is physics — never keyframe it by hand.
- **Lighting:** keep the `nocturne-window` pass on the portrait group; layers above `compositeZ` stay clean of the gobo.
- **Anti-Slop Bans:** No per-layer opacity flicker for blinks (use the visibilityRanges cel swap); no mesh subdivisions above 8 on face parts.

## 2. Asset Control Catalog (Use `assetRef` — Never Duplicate Geometry)

- `nocturne-baroque-25d/rig2d/baroque-portrait` (**rig2d**, 26 rig parts): Deformable 2.5D portrait: XY head-turn warp, cel blink swaps, physics hair + earrings, faceRig lip-sync.
  - `rig2dParams`: `angleX` (-30..30, default 0), `angleY` (-18..18, default 0), `eyeBlinkL` (0..1, default 0), `eyeBlinkR` (0..1, default 0), `mouthOpen` (0..1, default 0), `mouthForm` (-1..1, default 0), `browRaise` (0..1, default 0), `hairSway` (-24..24, default 0), `earringSwing` (-32..32, default 0)
  - `pose`: `neutral` | `gaze-left` | `gaze-right` | `downcast` | `startled`
  - `rig2dParts`: `hair_back`, `torso`, `neck`, `ear_l`, `ear_r`, `head`, `eye_l_white`, `eye_l_iris`, `eye_l_highlight`, `eye_l_lash`, `eye_r_white`, `eye_r_iris`, `eye_r_highlight`, `eye_r_lash`, `brow_l`, `brow_r`, `nose`, `mouth_closed`, `mouth_open`, `blush_l`, `blush_r`, `hair_front`, `hair_lock_l`, `hair_lock_r`, `earring_l`, `earring_r`
- `nocturne-baroque-25d/rig2d/pear-still-life` (**rig2d**, 3 rig parts): Squash-and-stretch still-life rig: warp squash drive with a physics leaf sway.
  - `rig2dParams`: `squash` (0..1, default 0), `sway` (-12..12, default 0)
  - `pose`: `rest` | `squashed`
- `nocturne-baroque-25d/vector/moon-medallion` (**vector**): Baroque crescent medallion prop: gold crescent with a companion star.
  - `partOverrides`: `crescent_disc`, `star_disc`

## 3. Film Usage (assetRef)

```json
{
  "packDependencies": [{ "packId": "nocturne-baroque-25d", "minRevision": 1, "packName": "Nocturne Baroque 2.5D" }],
  "beats": [{ "id": "beat-1", "durationSec": 4, "layers": [{ "id": "b1-hero", "kind": "rig2d", "x": 50, "y": 50, "widthPct": 60, "assetRef": "nocturne-baroque-25d/rig2d/baroque-portrait", "assetOverrides": { "pose": "gaze-right" } }] }]
}
```

_Reference any catalog asset as `<packId>/<kind>/<assetId>` and store only `assetOverrides` per beat. Never copy asset geometry into a film._

<!-- ===== M2M MACHINE SOURCE OF TRUTH (STRIPPED IN LEAN DIRECTOR VIEW) ===== -->

```json m2m-asset:rig2d:baroque-portrait
{
  "id": "baroque-portrait",
  "name": "Baroque Portrait",
  "description": "Deformable 2.5D portrait: XY head-turn warp, cel blink swaps, physics hair + earrings, faceRig lip-sync.",
  "tags": [
    "rig2d",
    "character",
    "baroque"
  ],
  "revision": 1,
  "kind": "rig2d",
  "viewBox": [
    200,
    240
  ],
  "aspectRatio": 0.8333,
  "colorSlots": [
    {
      "slotId": "skin",
      "label": "Skin",
      "mode": "pinned",
      "value": "#E8B48C"
    },
    {
      "slotId": "hair",
      "label": "Hair",
      "mode": "pinned",
      "value": "#2E2118"
    },
    {
      "slotId": "dress",
      "label": "Dress",
      "mode": "pinned",
      "value": "#3E2A4E"
    }
  ],
  "params": [
    {
      "id": "angleX",
      "label": "Head turn X",
      "min": -30,
      "defaultValue": 0,
      "max": 30
    },
    {
      "id": "angleY",
      "label": "Head turn Y",
      "min": -18,
      "defaultValue": 0,
      "max": 18
    },
    {
      "id": "eyeBlinkL",
      "label": "Blink L",
      "min": 0,
      "defaultValue": 0,
      "max": 1
    },
    {
      "id": "eyeBlinkR",
      "label": "Blink R",
      "min": 0,
      "defaultValue": 0,
      "max": 1
    },
    {
      "id": "mouthOpen",
      "label": "Mouth open",
      "min": 0,
      "defaultValue": 0,
      "max": 1
    },
    {
      "id": "mouthForm",
      "label": "Mouth form",
      "min": -1,
      "defaultValue": 0,
      "max": 1
    },
    {
      "id": "browRaise",
      "label": "Brow raise",
      "min": 0,
      "defaultValue": 0,
      "max": 1
    },
    {
      "id": "hairSway",
      "label": "Hair sway",
      "min": -24,
      "defaultValue": 0,
      "max": 24
    },
    {
      "id": "earringSwing",
      "label": "Earring swing",
      "min": -32,
      "defaultValue": 0,
      "max": 32
    }
  ],
  "warpDeformers": [
    {
      "id": "headTurn",
      "cols": 3,
      "rows": 3,
      "bounds": [
        62,
        50,
        76,
        92
      ],
      "paramIds": [
        "angleX",
        "angleY"
      ],
      "keyforms": [
        {
          "paramValues": {
            "angleX": 0,
            "angleY": 0
          },
          "controlPoints": [
            62.0,
            50.0,
            100.0,
            50.0,
            138.0,
            50.0,
            62.0,
            96.0,
            100.0,
            96.0,
            138.0,
            96.0,
            62.0,
            142.0,
            100.0,
            142.0,
            138.0,
            142.0
          ]
        },
        {
          "paramValues": {
            "angleX": 30,
            "angleY": 0
          },
          "controlPoints": [
            62.0,
            50.0,
            97.0,
            50.0,
            126.0,
            50.0,
            62.0,
            96.0,
            98.0,
            96.0,
            125.0,
            96.0,
            62.0,
            142.0,
            99.0,
            142.0,
            127.0,
            142.0
          ]
        },
        {
          "paramValues": {
            "angleX": -30,
            "angleY": 0
          },
          "controlPoints": [
            74.0,
            50.0,
            103.0,
            50.0,
            138.0,
            50.0,
            75.0,
            96.0,
            102.0,
            96.0,
            138.0,
            96.0,
            73.0,
            142.0,
            101.0,
            142.0,
            138.0,
            142.0
          ]
        },
        {
          "paramValues": {
            "angleX": 0,
            "angleY": 15
          },
          "controlPoints": [
            62.0,
            58.0,
            100.0,
            59.0,
            138.0,
            58.0,
            62.0,
            99.0,
            100.0,
            99.0,
            138.0,
            99.0,
            62.0,
            142.0,
            100.0,
            142.0,
            138.0,
            142.0
          ]
        },
        {
          "paramValues": {
            "angleX": 0,
            "angleY": -15
          },
          "controlPoints": [
            62.0,
            50.0,
            100.0,
            50.0,
            138.0,
            50.0,
            62.0,
            93.0,
            100.0,
            93.0,
            138.0,
            93.0,
            62.0,
            134.0,
            100.0,
            133.0,
            138.0,
            134.0
          ]
        }
      ]
    }
  ],
  "rotationDeformers": [
    {
      "id": "browL",
      "pivot": [
        86,
        87
      ],
      "paramIds": [
        "browRaise"
      ],
      "keyforms": [
        {
          "paramValues": {
            "browRaise": 0
          },
          "angleDeg": 0,
          "dx": 0,
          "dy": 0,
          "scaleX": 1,
          "scaleY": 1
        },
        {
          "paramValues": {
            "browRaise": 1
          },
          "angleDeg": -5,
          "dx": 0,
          "dy": -3,
          "scaleX": 1,
          "scaleY": 1
        }
      ]
    },
    {
      "id": "browR",
      "pivot": [
        114,
        87
      ],
      "paramIds": [
        "browRaise"
      ],
      "keyforms": [
        {
          "paramValues": {
            "browRaise": 0
          },
          "angleDeg": 0,
          "dx": 0,
          "dy": 0,
          "scaleX": 1,
          "scaleY": 1
        },
        {
          "paramValues": {
            "browRaise": 1
          },
          "angleDeg": 5,
          "dx": 0,
          "dy": -3,
          "scaleX": 1,
          "scaleY": 1
        }
      ]
    },
    {
      "id": "hairLockL",
      "pivot": [
        64,
        70
      ],
      "paramIds": [
        "hairSway"
      ],
      "keyforms": [
        {
          "paramValues": {
            "hairSway": -18
          },
          "angleDeg": -7,
          "dx": 0,
          "dy": 0,
          "scaleX": 1,
          "scaleY": 1
        },
        {
          "paramValues": {
            "hairSway": 0
          },
          "angleDeg": 0,
          "dx": 0,
          "dy": 0,
          "scaleX": 1,
          "scaleY": 1
        },
        {
          "paramValues": {
            "hairSway": 18
          },
          "angleDeg": 7,
          "dx": 0,
          "dy": 0,
          "scaleX": 1,
          "scaleY": 1
        }
      ]
    },
    {
      "id": "hairLockR",
      "pivot": [
        136,
        70
      ],
      "paramIds": [
        "hairSway"
      ],
      "keyforms": [
        {
          "paramValues": {
            "hairSway": -18
          },
          "angleDeg": -7,
          "dx": 0,
          "dy": 0,
          "scaleX": 1,
          "scaleY": 1
        },
        {
          "paramValues": {
            "hairSway": 0
          },
          "angleDeg": 0,
          "dx": 0,
          "dy": 0,
          "scaleX": 1,
          "scaleY": 1
        },
        {
          "paramValues": {
            "hairSway": 18
          },
          "angleDeg": 7,
          "dx": 0,
          "dy": 0,
          "scaleX": 1,
          "scaleY": 1
        }
      ]
    },
    {
      "id": "earringL",
      "pivot": [
        66,
        111
      ],
      "paramIds": [
        "earringSwing"
      ],
      "keyforms": [
        {
          "paramValues": {
            "earringSwing": -28
          },
          "angleDeg": -14,
          "dx": 0,
          "dy": 0,
          "scaleX": 1,
          "scaleY": 1
        },
        {
          "paramValues": {
            "earringSwing": 0
          },
          "angleDeg": 0,
          "dx": 0,
          "dy": 0,
          "scaleX": 1,
          "scaleY": 1
        },
        {
          "paramValues": {
            "earringSwing": 28
          },
          "angleDeg": 14,
          "dx": 0,
          "dy": 0,
          "scaleX": 1,
          "scaleY": 1
        }
      ]
    },
    {
      "id": "earringR",
      "pivot": [
        134,
        111
      ],
      "paramIds": [
        "earringSwing"
      ],
      "keyforms": [
        {
          "paramValues": {
            "earringSwing": -28
          },
          "angleDeg": -14,
          "dx": 0,
          "dy": 0,
          "scaleX": 1,
          "scaleY": 1
        },
        {
          "paramValues": {
            "earringSwing": 0
          },
          "angleDeg": 0,
          "dx": 0,
          "dy": 0,
          "scaleX": 1,
          "scaleY": 1
        },
        {
          "paramValues": {
            "earringSwing": 28
          },
          "angleDeg": 14,
          "dx": 0,
          "dy": 0,
          "scaleX": 1,
          "scaleY": 1
        }
      ]
    }
  ],
  "parts": [
    {
      "id": "hair_back",
      "sourceKind": "vectorPaths",
      "vectorLayers": [
        {
          "pathData": "M100 22 C138 22 156 54 158 96 C160 138 148 176 128 196 C118 206 108 210 100 210 C92 210 82 206 72 196 C52 176 40 138 42 96 C44 54 62 22 100 22 Z",
          "fill": {
            "kind": "solid",
            "color": "#2E2118"
          },
          "strokeWidth": 0,
          "fillRule": "evenodd",
          "blurPx": 0,
          "opacity": 1
        }
      ],
      "bounds": [
        40,
        20,
        120,
        192
      ],
      "drawOrder": -20,
      "colorSlot": "hair"
    },
    {
      "id": "torso",
      "sourceKind": "vectorPaths",
      "vectorLayers": [
        {
          "pathData": "M52 240 L60 176 Q100 152 140 176 L148 240 Z",
          "fill": {
            "kind": "solid",
            "color": "#3E2A4E"
          },
          "strokeWidth": 0,
          "fillRule": "evenodd",
          "blurPx": 0,
          "opacity": 1
        },
        {
          "pathData": "M84 164 Q100 176 116 164 L112 175 Q100 183 88 175 Z",
          "fill": {
            "kind": "solid",
            "color": "#C9973F"
          },
          "strokeWidth": 0,
          "fillRule": "evenodd",
          "blurPx": 0,
          "opacity": 1
        }
      ],
      "bounds": [
        50,
        150,
        100,
        90
      ],
      "drawOrder": -10,
      "colorSlot": "dress"
    },
    {
      "id": "neck",
      "sourceKind": "vectorPaths",
      "vectorLayers": [
        {
          "pathData": "M90 128 L110 128 L112 158 Q100 166 88 158 Z",
          "fill": {
            "kind": "solid",
            "color": "#C98A5E"
          },
          "strokeWidth": 0,
          "fillRule": "evenodd",
          "blurPx": 0,
          "opacity": 1
        }
      ],
      "bounds": [
        86,
        126,
        28,
        42
      ],
      "drawOrder": -5
    },
    {
      "id": "ear_l",
      "sourceKind": "vectorPaths",
      "vectorLayers": [
        {
          "pathData": "M 60 102 a 7 11 0 1 0 14 0 a 7 11 0 1 0 -14 0 Z",
          "fill": {
            "kind": "solid",
            "color": "#E8B48C"
          },
          "strokeWidth": 0,
          "fillRule": "evenodd",
          "blurPx": 0,
          "opacity": 1
        }
      ],
      "bounds": [
        58,
        90,
        18,
        24
      ],
      "drawOrder": 0
    },
    {
      "id": "ear_r",
      "sourceKind": "vectorPaths",
      "vectorLayers": [
        {
          "pathData": "M 126 102 a 7 11 0 1 0 14 0 a 7 11 0 1 0 -14 0 Z",
          "fill": {
            "kind": "solid",
            "color": "#E8B48C"
          },
          "strokeWidth": 0,
          "fillRule": "evenodd",
          "blurPx": 0,
          "opacity": 1
        }
      ],
      "bounds": [
        124,
        90,
        18,
        24
      ],
      "drawOrder": 0
    },
    {
      "id": "head",
      "sourceKind": "vectorPaths",
      "vectorLayers": [
        {
          "pathData": "M 66 97 a 34 43 0 1 0 68 0 a 34 43 0 1 0 -68 0 Z",
          "fill": {
            "kind": "solid",
            "color": "#E8B48C"
          },
          "strokeWidth": 0,
          "fillRule": "evenodd",
          "blurPx": 0,
          "opacity": 1
        }
      ],
      "bounds": [
        64,
        52,
        72,
        90
      ],
      "drawOrder": 10,
      "deformerId": "headTurn",
      "colorSlot": "skin"
    },
    {
      "id": "eye_l_white",
      "sourceKind": "vectorPaths",
      "vectorLayers": [
        {
          "pathData": "M 77.5 95 a 8.5 5.2 0 1 0 17.0 0 a 8.5 5.2 0 1 0 -17.0 0 Z",
          "fill": {
            "kind": "solid",
            "color": "#F3E9DC"
          },
          "strokeWidth": 0,
          "fillRule": "evenodd",
          "blurPx": 0,
          "opacity": 1
        }
      ],
      "bounds": [
        76,
        88,
        20,
        14
      ],
      "drawOrder": 20,
      "visibilityRanges": [
        {
          "paramId": "eyeBlinkL",
          "max": 0.82,
          "maxInclusive": false,
          "feather": 0
        }
      ]
    },
    {
      "id": "eye_l_iris",
      "sourceKind": "vectorPaths",
      "vectorLayers": [
        {
          "pathData": "M 82.4 95 a 3.6 3.6 0 1 0 7.2 0 a 3.6 3.6 0 1 0 -7.2 0 Z",
          "fill": {
            "kind": "solid",
            "color": "#4A3220"
          },
          "strokeWidth": 0,
          "fillRule": "evenodd",
          "blurPx": 0,
          "opacity": 1
        }
      ],
      "bounds": [
        81,
        90,
        10,
        10
      ],
      "drawOrder": 21,
      "clipMaskPartIds": [
        "eye_l_white"
      ],
      "visibilityRanges": [
        {
          "paramId": "eyeBlinkL",
          "max": 0.82,
          "maxInclusive": false,
          "feather": 0
        }
      ]
    },
    {
      "id": "eye_l_highlight",
      "sourceKind": "vectorPaths",
      "vectorLayers": [
        {
          "pathData": "M 86.2 93.4 a 1.2 1.2 0 1 0 2.4 0 a 1.2 1.2 0 1 0 -2.4 0 Z",
          "fill": {
            "kind": "solid",
            "color": "#FFFFFF"
          },
          "strokeWidth": 0,
          "fillRule": "evenodd",
          "blurPx": 0,
          "opacity": 1
        }
      ],
      "bounds": [
        85,
        91,
        5,
        5
      ],
      "drawOrder": 22,
      "visibilityRanges": [
        {
          "paramId": "eyeBlinkL",
          "max": 0.82,
          "maxInclusive": false,
          "feather": 0
        }
      ]
    },
    {
      "id": "eye_l_lash",
      "sourceKind": "vectorPaths",
      "vectorLayers": [
        {
          "pathData": "M78 96 Q86 101 94 96",
          "fill": {
            "kind": "none",
            "color": "none"
          },
          "strokeWidth": 2.6,
          "fillRule": "evenodd",
          "blurPx": 0,
          "opacity": 1,
          "stroke": {
            "kind": "solid",
            "color": "#0C0815"
          }
        }
      ],
      "bounds": [
        77,
        92,
        18,
        10
      ],
      "drawOrder": 23,
      "visibilityRanges": [
        {
          "paramId": "eyeBlinkL",
          "min": 0.82,
          "maxInclusive": true,
          "feather": 0
        }
      ]
    },
    {
      "id": "eye_r_white",
      "sourceKind": "vectorPaths",
      "vectorLayers": [
        {
          "pathData": "M 105.5 95 a 8.5 5.2 0 1 0 17.0 0 a 8.5 5.2 0 1 0 -17.0 0 Z",
          "fill": {
            "kind": "solid",
            "color": "#F3E9DC"
          },
          "strokeWidth": 0,
          "fillRule": "evenodd",
          "blurPx": 0,
          "opacity": 1
        }
      ],
      "bounds": [
        104,
        88,
        20,
        14
      ],
      "drawOrder": 20,
      "visibilityRanges": [
        {
          "paramId": "eyeBlinkR",
          "max": 0.82,
          "maxInclusive": false,
          "feather": 0
        }
      ]
    },
    {
      "id": "eye_r_iris",
      "sourceKind": "vectorPaths",
      "vectorLayers": [
        {
          "pathData": "M 110.4 95 a 3.6 3.6 0 1 0 7.2 0 a 3.6 3.6 0 1 0 -7.2 0 Z",
          "fill": {
            "kind": "solid",
            "color": "#4A3220"
          },
          "strokeWidth": 0,
          "fillRule": "evenodd",
          "blurPx": 0,
          "opacity": 1
        }
      ],
      "bounds": [
        109,
        90,
        10,
        10
      ],
      "drawOrder": 21,
      "clipMaskPartIds": [
        "eye_r_white"
      ],
      "visibilityRanges": [
        {
          "paramId": "eyeBlinkR",
          "max": 0.82,
          "maxInclusive": false,
          "feather": 0
        }
      ]
    },
    {
      "id": "eye_r_highlight",
      "sourceKind": "vectorPaths",
      "vectorLayers": [
        {
          "pathData": "M 114.2 93.4 a 1.2 1.2 0 1 0 2.4 0 a 1.2 1.2 0 1 0 -2.4 0 Z",
          "fill": {
            "kind": "solid",
            "color": "#FFFFFF"
          },
          "strokeWidth": 0,
          "fillRule": "evenodd",
          "blurPx": 0,
          "opacity": 1
        }
      ],
      "bounds": [
        113,
        91,
        5,
        5
      ],
      "drawOrder": 22,
      "visibilityRanges": [
        {
          "paramId": "eyeBlinkR",
          "max": 0.82,
          "maxInclusive": false,
          "feather": 0
        }
      ]
    },
    {
      "id": "eye_r_lash",
      "sourceKind": "vectorPaths",
      "vectorLayers": [
        {
          "pathData": "M106 96 Q114 101 122 96",
          "fill": {
            "kind": "none",
            "color": "none"
          },
          "strokeWidth": 2.6,
          "fillRule": "evenodd",
          "blurPx": 0,
          "opacity": 1,
          "stroke": {
            "kind": "solid",
            "color": "#0C0815"
          }
        }
      ],
      "bounds": [
        105,
        92,
        18,
        10
      ],
      "drawOrder": 23,
      "visibilityRanges": [
        {
          "paramId": "eyeBlinkR",
          "min": 0.82,
          "maxInclusive": true,
          "feather": 0
        }
      ]
    },
    {
      "id": "brow_l",
      "sourceKind": "vectorPaths",
      "vectorLayers": [
        {
          "pathData": "M79 86 Q86 82 93 85",
          "fill": {
            "kind": "none",
            "color": "none"
          },
          "strokeWidth": 2.4,
          "fillRule": "evenodd",
          "blurPx": 0,
          "opacity": 1,
          "stroke": {
            "kind": "solid",
            "color": "#0C0815"
          }
        }
      ],
      "bounds": [
        78,
        80,
        16,
        9
      ],
      "drawOrder": 24,
      "deformerId": "browL"
    },
    {
      "id": "brow_r",
      "sourceKind": "vectorPaths",
      "vectorLayers": [
        {
          "pathData": "M107 85 Q114 82 121 86",
          "fill": {
            "kind": "none",
            "color": "none"
          },
          "strokeWidth": 2.4,
          "fillRule": "evenodd",
          "blurPx": 0,
          "opacity": 1,
          "stroke": {
            "kind": "solid",
            "color": "#0C0815"
          }
        }
      ],
      "bounds": [
        106,
        80,
        16,
        9
      ],
      "drawOrder": 24,
      "deformerId": "browR"
    },
    {
      "id": "nose",
      "sourceKind": "vectorPaths",
      "vectorLayers": [
        {
          "pathData": "M100 102 L97 114 Q100 117 104 115",
          "fill": {
            "kind": "none",
            "color": "none"
          },
          "strokeWidth": 2,
          "fillRule": "evenodd",
          "blurPx": 0,
          "opacity": 1,
          "stroke": {
            "kind": "solid",
            "color": "#C98A5E"
          }
        }
      ],
      "bounds": [
        95,
        100,
        12,
        18
      ],
      "drawOrder": 25
    },
    {
      "id": "mouth_closed",
      "sourceKind": "vectorPaths",
      "vectorLayers": [
        {
          "pathData": "M90 126 Q100 130 110 126",
          "fill": {
            "kind": "none",
            "color": "none"
          },
          "strokeWidth": 2.2,
          "fillRule": "evenodd",
          "blurPx": 0,
          "opacity": 1,
          "stroke": {
            "kind": "solid",
            "color": "#A33B3B"
          }
        }
      ],
      "bounds": [
        88,
        122,
        24,
        10
      ],
      "drawOrder": 26,
      "visibilityRanges": [
        {
          "paramId": "mouthOpen",
          "max": 0.15,
          "maxInclusive": false,
          "feather": 0
        }
      ]
    },
    {
      "id": "mouth_open",
      "sourceKind": "vectorPaths",
      "vectorLayers": [
        {
          "pathData": "M 93 128 a 7 5 0 1 0 14 0 a 7 5 0 1 0 -14 0 Z",
          "fill": {
            "kind": "solid",
            "color": "#7E2A2A"
          },
          "strokeWidth": 0,
          "fillRule": "evenodd",
          "blurPx": 0,
          "opacity": 1
        },
        {
          "pathData": "M 96 130 a 4 2.4 0 1 0 8 0 a 4 2.4 0 1 0 -8 0 Z",
          "fill": {
            "kind": "solid",
            "color": "#C96A6A"
          },
          "strokeWidth": 0,
          "fillRule": "evenodd",
          "blurPx": 0,
          "opacity": 1
        }
      ],
      "bounds": [
        91,
        121,
        18,
        14
      ],
      "drawOrder": 26,
      "visibilityRanges": [
        {
          "paramId": "mouthOpen",
          "min": 0.15,
          "maxInclusive": true,
          "feather": 0
        }
      ]
    },
    {
      "id": "blush_l",
      "sourceKind": "vectorPaths",
      "vectorLayers": [
        {
          "pathData": "M 70 112 a 6 3.4 0 1 0 12 0 a 6 3.4 0 1 0 -12 0 Z",
          "fill": {
            "kind": "solid",
            "color": "#D97B6C",
            "opacity": 0.55
          },
          "strokeWidth": 0,
          "fillRule": "evenodd",
          "blurPx": 0,
          "opacity": 1
        }
      ],
      "bounds": [
        69,
        108,
        14,
        8
      ],
      "drawOrder": 27
    },
    {
      "id": "blush_r",
      "sourceKind": "vectorPaths",
      "vectorLayers": [
        {
          "pathData": "M 118 112 a 6 3.4 0 1 0 12 0 a 6 3.4 0 1 0 -12 0 Z",
          "fill": {
            "kind": "solid",
            "color": "#D97B6C",
            "opacity": 0.55
          },
          "strokeWidth": 0,
          "fillRule": "evenodd",
          "blurPx": 0,
          "opacity": 1
        }
      ],
      "bounds": [
        117,
        108,
        14,
        8
      ],
      "drawOrder": 27
    },
    {
      "id": "hair_front",
      "sourceKind": "vectorPaths",
      "vectorLayers": [
        {
          "pathData": "M62 78 C64 48 80 34 100 34 C120 34 136 48 138 78 C132 70 126 66 120 68 C118 76 112 80 106 78 C102 84 96 84 92 78 C86 82 80 78 79 70 C72 68 66 72 62 78 Z",
          "fill": {
            "kind": "solid",
            "color": "#2E2118"
          },
          "strokeWidth": 0,
          "fillRule": "evenodd",
          "blurPx": 0,
          "opacity": 1
        }
      ],
      "bounds": [
        60,
        32,
        80,
        54
      ],
      "drawOrder": 30,
      "deformerId": "headTurn",
      "colorSlot": "hair"
    },
    {
      "id": "hair_lock_l",
      "sourceKind": "vectorPaths",
      "vectorLayers": [
        {
          "pathData": "M58 66 C50 92 50 122 58 148 C62 158 70 156 71 146 C72 122 70 94 66 70 Z",
          "fill": {
            "kind": "solid",
            "color": "#2E2118"
          },
          "strokeWidth": 0,
          "fillRule": "evenodd",
          "blurPx": 0,
          "opacity": 1
        }
      ],
      "bounds": [
        48,
        64,
        26,
        88
      ],
      "drawOrder": 31,
      "deformerId": "hairLockL",
      "colorSlot": "hair"
    },
    {
      "id": "hair_lock_r",
      "sourceKind": "vectorPaths",
      "vectorLayers": [
        {
          "pathData": "M142 66 C150 92 150 122 142 148 C138 158 130 156 129 146 C128 122 130 94 134 70 Z",
          "fill": {
            "kind": "solid",
            "color": "#2E2118"
          },
          "strokeWidth": 0,
          "fillRule": "evenodd",
          "blurPx": 0,
          "opacity": 1
        }
      ],
      "bounds": [
        126,
        64,
        26,
        88
      ],
      "drawOrder": 31,
      "deformerId": "hairLockR",
      "colorSlot": "hair"
    },
    {
      "id": "earring_l",
      "sourceKind": "vectorPaths",
      "vectorLayers": [
        {
          "pathData": "M66 112 C60 122 59 130 66 136 C73 130 72 122 66 112 Z",
          "fill": {
            "kind": "solid",
            "color": "#C9973F"
          },
          "strokeWidth": 0,
          "fillRule": "evenodd",
          "blurPx": 0,
          "opacity": 1
        },
        {
          "pathData": "M 63.6 124 a 2.4 2.4 0 1 0 4.8 0 a 2.4 2.4 0 1 0 -4.8 0 Z",
          "fill": {
            "kind": "solid",
            "color": "#7E2A4E"
          },
          "strokeWidth": 0,
          "fillRule": "evenodd",
          "blurPx": 0,
          "opacity": 1
        }
      ],
      "bounds": [
        58,
        110,
        16,
        28
      ],
      "drawOrder": 33,
      "deformerId": "earringL"
    },
    {
      "id": "earring_r",
      "sourceKind": "vectorPaths",
      "vectorLayers": [
        {
          "pathData": "M134 112 C128 122 127 130 134 136 C141 130 140 122 134 112 Z",
          "fill": {
            "kind": "solid",
            "color": "#C9973F"
          },
          "strokeWidth": 0,
          "fillRule": "evenodd",
          "blurPx": 0,
          "opacity": 1
        },
        {
          "pathData": "M 131.6 124 a 2.4 2.4 0 1 0 4.8 0 a 2.4 2.4 0 1 0 -4.8 0 Z",
          "fill": {
            "kind": "solid",
            "color": "#7E2A4E"
          },
          "strokeWidth": 0,
          "fillRule": "evenodd",
          "blurPx": 0,
          "opacity": 1
        }
      ],
      "bounds": [
        126,
        110,
        16,
        28
      ],
      "drawOrder": 33,
      "deformerId": "earringR"
    }
  ],
  "physics2d": [
    {
      "id": "hairEarrings",
      "preRollSec": 0.5,
      "inputs": [
        {
          "paramId": "angleX",
          "weight": 0.6,
          "kind": "position"
        },
        {
          "paramId": "angleY",
          "weight": 0.4,
          "kind": "position"
        }
      ],
      "pendulums": [
        {
          "length": 1.2,
          "stiffness": 28,
          "damping": 0.86,
          "mass": 1.0,
          "maxAngleDeg": 26
        },
        {
          "length": 0.8,
          "stiffness": 40,
          "damping": 0.9,
          "mass": 0.6,
          "maxAngleDeg": 20
        }
      ],
      "outputs": [
        {
          "pendulumIndex": 0,
          "targetParamId": "hairSway",
          "scale": 0.08
        },
        {
          "pendulumIndex": 1,
          "targetParamId": "earringSwing",
          "scale": 0.06
        }
      ]
    }
  ],
  "posePresets": [
    {
      "id": "neutral",
      "label": "Neutral",
      "values": {
        "angleX": 0,
        "angleY": 0,
        "browRaise": 0,
        "mouthOpen": 0
      }
    },
    {
      "id": "gaze-left",
      "label": "Gaze left",
      "values": {
        "angleX": -16,
        "angleY": 2
      }
    },
    {
      "id": "gaze-right",
      "label": "Gaze right",
      "values": {
        "angleX": 16,
        "angleY": 2
      }
    },
    {
      "id": "downcast",
      "label": "Downcast",
      "values": {
        "angleY": -9,
        "eyeBlinkL": 0.4,
        "eyeBlinkR": 0.4
      }
    },
    {
      "id": "startled",
      "label": "Startled",
      "values": {
        "mouthOpen": 0.75,
        "browRaise": 0.85,
        "angleY": 5
      }
    }
  ],
  "expressionPresets": [
    {
      "id": "sleepy",
      "values": {
        "eyeBlinkL": 0.9,
        "eyeBlinkR": 0.9,
        "mouthOpen": 0.1
      }
    },
    {
      "id": "smile",
      "values": {
        "mouthForm": 1,
        "mouthOpen": 0.25
      }
    }
  ],
  "faceRigDefaults": {
    "blinkIntervalSec": 2.8,
    "blinkSeed": 7
  },
  "lighting2dDefaults": [
    {
      "id": "nocturne-window",
      "enabled": true,
      "ambientShadow": {
        "color": "#2D1E4A",
        "opacity": 0.45,
        "blendMode": "multiply"
      },
      "keyLights": [
        {
          "id": "window",
          "kind": "windowBeam",
          "angleDeg": -38,
          "positionPct": [
            64,
            52
          ],
          "widthPct": 38,
          "featherPx": 6,
          "color": "#FFE8DC",
          "intensity": 1.1,
          "shadowPunch": 0.95,
          "blendMode": "screen",
          "parallaxDepth": 0.25
        }
      ],
      "rimLight": {
        "enabled": true,
        "angleDeg": -40,
        "widthPx": 3,
        "blurPx": 1.5,
        "color": "#FFF0E6",
        "opacity": 0.75,
        "blendMode": "screen"
      },
      "innerOcclusion": {
        "enabled": true,
        "radiusPx": 8,
        "color": "#140B26",
        "opacity": 0.32
      },
      "excludeDarkInkLuma": 0.06
    }
  ]
}
```

```json m2m-asset:rig2d:pear-still-life
{
  "id": "pear-still-life",
  "name": "Pear Still Life",
  "description": "Squash-and-stretch still-life rig: warp squash drive with a physics leaf sway.",
  "tags": [
    "rig2d",
    "prop",
    "still-life"
  ],
  "revision": 1,
  "kind": "rig2d",
  "viewBox": [
    120,
    120
  ],
  "aspectRatio": 1,
  "colorSlots": [
    {
      "slotId": "pear",
      "label": "Pear skin",
      "mode": "pinned",
      "value": "#B49A4A",
      "targetPartIds": [
        "pear_body"
      ]
    }
  ],
  "params": [
    {
      "id": "squash",
      "label": "Squash",
      "min": 0,
      "defaultValue": 0,
      "max": 1
    },
    {
      "id": "sway",
      "label": "Leaf sway",
      "min": -12,
      "defaultValue": 0,
      "max": 12
    }
  ],
  "warpDeformers": [
    {
      "id": "squashWarp",
      "cols": 3,
      "rows": 2,
      "bounds": [
        36,
        18,
        52,
        84
      ],
      "paramIds": [
        "squash"
      ],
      "keyforms": [
        {
          "paramValues": {
            "squash": 0
          },
          "controlPoints": [
            36,
            18,
            62,
            18,
            88,
            18,
            36,
            102,
            62,
            102,
            88,
            102
          ]
        },
        {
          "paramValues": {
            "squash": 1
          },
          "controlPoints": [
            36,
            34,
            62,
            34,
            88,
            34,
            38,
            98,
            62,
            98,
            86,
            98
          ]
        }
      ]
    }
  ],
  "rotationDeformers": [
    {
      "id": "leafSway",
      "pivot": [
        62,
        24
      ],
      "paramIds": [
        "sway"
      ],
      "keyforms": [
        {
          "paramValues": {
            "sway": -10
          },
          "angleDeg": -10,
          "dx": 0,
          "dy": 0,
          "scaleX": 1,
          "scaleY": 1
        },
        {
          "paramValues": {
            "sway": 0
          },
          "angleDeg": 0,
          "dx": 0,
          "dy": 0,
          "scaleX": 1,
          "scaleY": 1
        },
        {
          "paramValues": {
            "sway": 10
          },
          "angleDeg": 10,
          "dx": 0,
          "dy": 0,
          "scaleX": 1,
          "scaleY": 1
        }
      ]
    }
  ],
  "parts": [
    {
      "id": "plate",
      "sourceKind": "vectorPaths",
      "vectorLayers": [
        {
          "pathData": "M 22 102 a 38 8 0 1 0 76 0 a 38 8 0 1 0 -76 0 Z",
          "fill": {
            "kind": "solid",
            "color": "#8C95A3"
          },
          "strokeWidth": 0,
          "fillRule": "evenodd",
          "blurPx": 0,
          "opacity": 1
        }
      ],
      "bounds": [
        20,
        92,
        80,
        20
      ],
      "drawOrder": -2
    },
    {
      "id": "pear_body",
      "sourceKind": "vectorPaths",
      "vectorLayers": [
        {
          "pathData": "M60 22 C66 30 64 38 68 46 C80 60 84 76 78 90 C72 103 48 103 42 90 C36 76 40 60 52 46 C56 38 54 30 60 22 Z",
          "fill": {
            "kind": "solid",
            "color": "#B49A4A"
          },
          "strokeWidth": 0,
          "fillRule": "evenodd",
          "blurPx": 0,
          "opacity": 1
        }
      ],
      "bounds": [
        36,
        18,
        52,
        88
      ],
      "drawOrder": 0,
      "deformerId": "squashWarp",
      "colorSlot": "pear"
    },
    {
      "id": "leaf",
      "sourceKind": "vectorPaths",
      "vectorLayers": [
        {
          "pathData": "M 65 26 a 9 4.5 0 1 0 18 0 a 9 4.5 0 1 0 -18 0 Z",
          "fill": {
            "kind": "solid",
            "color": "#5C7A3A"
          },
          "strokeWidth": 0,
          "fillRule": "evenodd",
          "blurPx": 0,
          "opacity": 1
        },
        {
          "pathData": "M60 24 L72 24",
          "fill": {
            "kind": "none",
            "color": "none"
          },
          "strokeWidth": 2.4,
          "fillRule": "evenodd",
          "blurPx": 0,
          "opacity": 1,
          "stroke": {
            "kind": "solid",
            "color": "#4A3220"
          }
        }
      ],
      "bounds": [
        58,
        18,
        26,
        14
      ],
      "drawOrder": 3,
      "deformerId": "leafSway"
    }
  ],
  "physics2d": [
    {
      "id": "leafPhysics",
      "preRollSec": 0.5,
      "inputs": [
        {
          "paramId": "squash",
          "weight": 1,
          "kind": "position"
        }
      ],
      "pendulums": [
        {
          "length": 0.9,
          "stiffness": 30,
          "damping": 0.88,
          "mass": 0.8,
          "maxAngleDeg": 18
        }
      ],
      "outputs": [
        {
          "pendulumIndex": 0,
          "targetParamId": "sway",
          "scale": 0.5
        }
      ]
    }
  ],
  "posePresets": [
    {
      "id": "rest",
      "values": {
        "squash": 0
      }
    },
    {
      "id": "squashed",
      "values": {
        "squash": 1
      }
    }
  ]
}
```

```json m2m-asset:vector:moon-medallion
{
  "id": "moon-medallion",
  "name": "Moon Medallion",
  "description": "Baroque crescent medallion prop: gold crescent with a companion star.",
  "tags": [
    "vector",
    "prop"
  ],
  "revision": 1,
  "kind": "vector",
  "viewBox": "0 0 1000 1000",
  "aspectRatio": 1,
  "animatableParts": [
    {
      "partId": "crescent_disc",
      "label": "Crescent disc",
      "animatableChannels": [
        "rotationDeg",
        "opacity"
      ]
    },
    {
      "partId": "star_disc",
      "label": "Star disc",
      "animatableChannels": [
        "scale",
        "opacity"
      ]
    }
  ],
  "layers": [
    {
      "id": "crescent_disc",
      "kind": "shape",
      "name": "Crescent disc",
      "shapeKind": "circleOrb",
      "x": 46,
      "y": 50,
      "z": 10,
      "widthPct": 52,
      "colorTone": "accent"
    },
    {
      "id": "crescent_shadow",
      "kind": "shape",
      "name": "Crescent cut",
      "shapeKind": "circleOrb",
      "x": 57,
      "y": 44,
      "z": 11,
      "widthPct": 46,
      "colorTone": "secondary"
    },
    {
      "id": "star_disc",
      "kind": "shape",
      "name": "Star disc",
      "shapeKind": "circleOrb",
      "x": 76,
      "y": 26,
      "z": 12,
      "widthPct": 12,
      "colorTone": "accent"
    }
  ]
}
```
