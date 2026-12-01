# Checkmate at Dusk

**Pitch:** Wren, a quiet kid sent to fetch chalk, falls through the storeroom floor into the
Checkered Kingdom, where the lonely Rook King's Shadow Spring is swallowing the board. With
Gambit the grumpy knight-horse, Wren talks enemies down instead of fighting them, solves the
Rook Maze and reaches the throne to close the Spring.
**Theme:** dark, funny, warm · kit: Castle + Haunted (purple dark world) · length: about 15 minutes
**Inspired by** Deltarune's feel (a dark world under an ordinary town, ACT/SPARE instead of
fights, a party member). The world, cast, art and music are all original.

## Story
- Opening: the last class of the day; the teacher sends Wren to the storeroom for chalk.
  Picking it up opens the floor.
- Goal: reach the Shadow Spring in the Rook King's castle and close it to get home.
- Ending: the spared King lets the Spring close, Gambit says goodbye, Wren wakes up in class
  with a tiny white knight in their pocket.

## Scenes (UxROM, 8 scenes)
| # | scene | size | music | who's here | way in / out |
|---|---|---|---|---|---|
| 0 | Title | 1x1 | Chalk Dust | Wren, Gambit | Start |
| 1 | Closet | 1x1 | Chalk Dust | chalk, mop | falls to Dusk Field |
| 2 | Dusk Field | 2x1 | Dusk Field | Gambit, Pawn Patrol | east -> Pawn Town |
| 3 | Pawn Town | 1x1 | Pawn Town | Baker, Dice Kid, Red Pawn, Old Pawn | west -> Field, north -> Maze |
| 4 | Rook Maze | 1x1 | Rook Maze | 2 push rooks, gate, sugar cube | south -> Town, north -> Hall |
| 5 | Castle Hall | 1x1 | Rook Maze | Checker Twins, Pawn Guard | south -> Maze, north -> Throne |
| 6 | Throne Room | 1x1 | Checkmate | Rook King, Shadow Spring | Spring -> Classroom |
| 7 | Classroom | 1x1 | Chalk Dust | Teacher | the end |

## Encounters (ACT / SPARE)
Talking to an enemy opens a menu: LOOK, two ACTs, SPARE. Each right ACT adds 50 MERCY once;
SPARE works at 100.
- Pawn Patrol: needs Gambit in the party first. SALUTE, CHEER.
- Checker Twins: HOP WITH GAMBIT (only works with Gambit), PRAISE BOTH.
- Rook King: TALK, GIVE CAKE (needs the Checker Cake).

## Puzzle chain
1. Take the chalk in the Closet -> fall to the Dusk Field (`has chalk`)
2. Talk to Gambit, answer YES -> he follows (`gambit joined`)
3. Spare the Pawn Patrol -> the road east opens (`pawn spared`)
4. Talk to the Baker -> learns about the sugar cube (`met baker`)
5. Push both rooks up onto the plates in the Rook Maze -> the gate opens (`gate open`)
6. Take the sugar cube -> (`has sugar`); give it to the Baker -> Checker Cake (`has cake`)
7. Spare the Checker Twins -> the throne door opens (`twins spared`)
8. TALK + GIVE CAKE + SPARE the Rook King (`king spared`)
9. Touch the Shadow Spring -> Gambit leaves, home to the Classroom (the end)
Optional: the Dice Kid's dice game (random), townsfolk with random chatter.

## Characters
| name | where | look (piece, palette) | wants | says first |
|---|---|---|---|---|
| Wren | player | wren walk, hero | to go home | - |
| Gambit | Dusk Field, then follows | gambit walk, pieces | someone to guide | "Another lost light-worlder." |
| Pawn Patrol | Dusk Field | pawn, pieces | respect | "No one passes without a knight's escort." |
| Baker (Bishop of Baking) | Pawn Town | baker, red | his sugar cube | "I only cut cake diagonally." |
| Dice Kid | Pawn Town | dicekid, gold | someone to roll with | "Rolling is my whole thing." |
| Checker Twins | Castle Hall | redchecker / blackchecker | a trick | "Show us a trick first!" |
| Rook King | Throne Room | king, pieces | a visitor | "Everyone always wants to take the King." |
| Teacher | Classroom | teacher, red | chalk | "Don't dawdle!" |

## Palettes
BG 0 dusk `0F 03 13 24` · BG 1 castle `0F 00 10 2C` · BG 2 warm `0F 07 17 27` · BG 3 text/checker `0F 00 10 30`
SP 0 hero `0F 0F 12 37` · SP 1 pieces `0F 0F 00 30` · SP 2 red `0F 0F 16 36` · SP 3 gold `0F 0F 28 38`

## Music and sounds
| song | style, key | scenes |
|---|---|---|
| Chalk Dust | ballad C, seed 8 | Title, Closet, Classroom |
| Dusk Field | mystery A, seed 6 | Dusk Field |
| Pawn Town | jaunty C, seed 12 | Pawn Town |
| Rook Maze | march A, seed 8 | Rook Maze, Castle Hall |
| Checkmate | action A, seed 6 | Throne Room |

Sounds: get, select, boom (encounter start), unlock, magic, wrong, powerup (spared), talk.
B button: Gambit gives a hint for the current step (or "nobody to ask" before he joins).

## Walkthrough
Title -> Start. Closet: up to the shelf gap, take the chalk. Field: try the Pawn (refused),
recruit Gambit, press B, Pawn: LOOK, SPARE (too early), SALUTE, CHEER, SPARE. Town: Baker,
Dice Kid (roll), Red Pawn, north. Maze: push the left rook up 3, the right rook up 3, take the
sugar. Back to town for the cake, then through the maze to the Hall: Pawn Guard, Twins: HOP,
PRAISE, SPARE. Throne: King: SPARE (too early), TALK, GIVE CAKE, SPARE. Spring -> Classroom.
playtest.py checks all of it (75 checks, all PASS on 2026-12-01).

## Budget left
BG tiles 81/192 · sprite tiles 152/256 · scenes 8 (UxROM fits ~90) · flags 22/64 · variables 4/32 · songs 5/32 · sounds 8/32
