# Robot Lost in Space

**Pitch:** B0-LT, a little cleaning robot, wakes up alone on dark Starhaven Station after a
solar storm. Restart the reactor, get past security and radio the crew home.
**Theme:** quiet, wondrous, funny · kit: Space station · length: about 15 minutes

## Story
- Opening: B0-LT powers up in the storage bay. Everything is dark and the crew is gone.
- Goal: call the crew home.
- Ending: the shuttle docks and the captain thanks B0-LT.

## Scenes
| # | scene | size | music | who's here | way in / out |
|---|---|---|---|---|---|
| 1 | Storage | 1x1 | Dark Station / Starhaven | Rusty, watering can | door -> Corridor |
| 2 | Corridor | 2x1 | Dark Station / Starhaven | 2 security lasers | doors to Storage, Greenhouse, Reactor, Bridge |
| 3 | Greenhouse | 1x1 | Greenhouse | Glorp, 3 plants | door -> Corridor |
| 4 | Reactor | 1x1 | Reactor | fuel slot / glowing core | door -> Corridor |
| 5 | Bridge | 1x1 | Dark Station / Starhaven | radio, captain's log | door -> Corridor; radio -> Dock |
| 6 | Dock | 1x1 | Fanfare, Home Again | Captain, Rusty | ending |

## Puzzle chain
1. Talk to Rusty -> learns the reactor needs a fuel cell from the greenhouse (`met rusty`)
2. Take the watering can in Storage -> `has can`
3. Water the 3 wilted plants in the Greenhouse -> `watered` = 3, `plants bloom`
4. Glorp, happy, gives the fuel cell -> `has cell`
5. Put the cell in the Reactor's fuel slot -> `power`
6. Rusty, recharged, gives the captain's keycard -> `has card`
7. Use the keycard on the corridor lasers -> `lasers off`
8. Bridge: read the captain's log (Moon Base Luna); answer the radio -> `called` -> Dock

## Characters
| name | where | look | wants | says first |
|---|---|---|---|---|
| B0-LT | player | white robot, blue visor (SP 0) | the crew back | - |
| Rusty | Storage, Dock | rusty orange robot (SP 3) | power | "Bzzt... B0-LT? You're awake!" |
| Glorp | Greenhouse | yellow blob alien (SP 2) | his plants to live | "GLORP! Shiny rock warm." |
| Captain Vega | Dock | brown uniform (SP 3) | to come home | "B0-LT! You saved Starhaven!" |

## Palettes
BG 0 metal `0F 00 10 20` · BG 1 night/screens `0F 01 11 30` · BG 2 greenhouse `0F 09 1A 2A` ·
BG 3 hazard + text `0F 06 16 38` / SP 0 B0-LT `0F 0F 21 30` · SP 1 plants `0F 0A 1A 30` ·
SP 2 Glorp + items `0F 18 28 38` · SP 3 rust/crew `0F 07 17 37`

## Music and sounds
| song | style, key | scenes |
|---|---|---|
| Dark Station | mystery, E | Storage, Corridor, Bridge (before power) |
| Starhaven | town, G | same rooms after power |
| Greenhouse | magic, G | Greenhouse |
| Reactor | action, E | Reactor |
| Fanfare | victory, G | Dock arrival |
| Home Again | ballad, G | Dock |

Sounds: get, select, magic, powerup, door, wrong

## Walkthrough
Rusty -> can -> greenhouse plants x3 -> Glorp -> reactor -> Rusty (keycard) -> lasers ->
bridge log -> radio (try a wrong answer, then Moon base) -> dock ending.
