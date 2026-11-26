; NES Studio engine runtime: top-down scenes, a 16x16 player, actors and
; triggers running scripts, text boxes, exits between scenes, and music.
;
; Built for one of two cartridges, picked with ca65 -D MAPPER=n:
;   MAPPER = 0  NROM:  32 KB PRG-ROM + 8 KB CHR-ROM, no banking.
;   MAPPER = 2  UxROM: 128 KB PRG-ROM in 16 KB banks + 8 KB CHR-RAM. Banks 0-6
;               switch in at $8000 and hold scene data (each scene, with its
;               scripts and text, sits whole in one bank; bank 0 also holds
;               the CHR copied to CHR-RAM at power-on). Bank 7 is fixed at
;               $C000 and holds the code, songs and shared tables.
;
; The build step (tools/build.py) writes the project's data into the
; generated-data folder, which ca65 searches for these:
;   chr.bin      8192 bytes: BG pattern table ($0000) + sprite table ($1000);
;                BG tiles $C0-$FF are the text-box font and border
;   palette.bin    32 bytes: 4 BG palettes + 4 sprite palettes
;   solid.bin     256 bytes: 1 for each BG tile the player can't walk into
;   font.inc      text-box tile numbers
;   songs.inc     songs and the note period table (see tools/music.py)
;   scenes.inc    start position, player sheet, and per scene:
;                 sceneN_nt   1024 bytes: 960 tile numbers + 64 attribute bytes
;                 sceneN_spr  count, then OAM entries (y-1, tile, attr, x)
;                 sceneN_act  count, then x, y, tile, attr, flags, facing,
;                             script pointer (8 bytes each)
;                 sceneN_exit count, then x0, y0, x1, y1 (tiles), to, toX, toY
;                 sceneN_trig count, then x0, y0, x1, y1 (tiles), script pointer
;                 sceneN_start the scene's start script
;                 scripts     bytecode, see "Scripts" below
;                 text        page count, then PAGE_LINES x LINE_CHARS bytes a page;
;                             a byte below $20 prints that variable's value
;
; OAM: slots 0-3 player, then 4 per actor, then the scene's sprites.
; Actors are copied into RAM (act_* arrays) when a scene loads, so they can
; move, turn and hide; they go back to their ROM places on the next load.

.include "font.inc"

.ifndef MAPPER
MAPPER = 0
.endif

PPUCTRL   = $2000
PPUMASK   = $2001
PPUSTATUS = $2002
OAMADDR   = $2003
PPUSCROLL = $2005
PPUADDR   = $2006
PPUDATA   = $2007
OAMDMA    = $4014
JOY1      = $4016
APUFRAME  = $4017

; PPUCTRL: NMI on, sprites use the pattern table at $1000, BG at $0000.
CTRL_VALUE = %10001000
; PPUMASK: show BG and sprites, including the leftmost 8 pixels.
MASK_VALUE = %00011110

BTN_A     = %10000000
BTN_RIGHT = %00000001
BTN_LEFT  = %00000010
BTN_DOWN  = %00000100
BTN_UP    = %00001000

FACE_DOWN  = 0
FACE_UP    = 1
FACE_RIGHT = 2
FACE_LEFT  = 3

; player hitbox inside the 16x16 sprite: the feet, so heads can overlap walls
HIT_L = 3
HIT_R = 12
HIT_T = 8
HIT_B = 15
ACTOR_TOP = 4           ; actors block from 4 pixels below their top edge
ACTOR_SIZE = 8          ; bytes per actor record
MAX_ACTORS = 8
; act_flags bits (the first three come from the ROM record)
AF_SHEET    = %00000001 ; has a walk sheet like the player's
AF_WANDER   = %00000010 ; wanders near its starting place
AF_HIDDEN   = %00000100 ; not drawn, not solid, can't be talked to
AF_WALKING  = %00001000 ; heading for act_tx/act_ty
AF_SCRIPTED = %00010000 ; a script is moving it: walls don't stop it
WANDER_RANGE = 32       ; wanderers stay this close to where they started
PLAYER_ID = $FF         ; actor number scripts use for the player
EXIT_SIZE = 7           ; bytes per exit record
TRIG_SIZE = 6           ; bytes per trigger record

; script opcodes (tools/script.py writes these)
OP_END   = 0            ; stop
OP_TEXT  = 1            ; text pointer (2): show a text box
OP_SET   = 2            ; flag: set it
OP_CLEAR = 3            ; flag: clear it
OP_IF    = 4            ; flag, else pointer (2): go on if set, else jump
OP_JUMP  = 5            ; pointer (2)
OP_SCENE = 6            ; scene, x, y: go to a scene
OP_WAIT  = 7            ; frames: pause
OP_MUSIC = 8            ; song ($FF = stop): play a song
OP_SETVAR = 9           ; variable, value
OP_ADDVAR = 10          ; variable, amount (stops at 255)
OP_SUBVAR = 11          ; variable, amount (stops at 0)
OP_IFVAR = 12           ; variable, test, value, else pointer (2)
OP_CHOICE = 13          ; count, prompt line, count x option lines, count x pointers
OP_MOVE  = 14           ; actor ($FF = player), x, y: walk there
OP_FACE  = 15           ; actor, direction
OP_SHOW  = 16           ; actor, 0 = hide / 1 = show
OP_COUNT = 17

VAR_MARK_END = $20      ; text bytes below this print a variable
CHOICE_TOP = BOX_TEXT + 2   ; first answer's row
CHOICE_COL = 5          ; answers start here; the cursor sits 2 to the left

; scene_music values
MUSIC_KEEP = $FE        ; leave whatever is playing
MUSIC_STOP = $FF

; text box: rows 20-28, text on rows 22, 24, 26, columns 2-29
BOX_TOP    = 20
BOX_BOTTOM = 28
BOX_TEXT   = 22
BOX_SPRITE_Y = BOX_TOP * 8 - 8      ; OAM Y at which a sprite reaches the box
BOX_ATTR_ADDR = $23C0 + (BOX_TOP / 4) * 8
BOX_ATTR_LEN  = 24                  ; attribute rows 5-7 (pixel rows 160-255)

.segment "HEADER"
    .byte "NES", $1A
.if MAPPER = 2
    .byte 8             ; 8 x 16 KB PRG-ROM
    .byte 0             ; CHR-RAM
    .byte $21           ; mapper 2 (UxROM), vertical mirroring
.else
    .byte 2             ; 2 x 16 KB PRG-ROM
    .byte 1             ; 1 x 8 KB CHR-ROM
    .byte $01           ; mapper 0 (NROM), vertical mirroring
.endif
    .byte $00
    .res 8, $00

.segment "ZEROPAGE"
; keep the first seven in this order: tests/boot_test.lua reads them
nmi_count:   .res 1     ; $00
buttons:     .res 1     ; $01
player_x:    .res 1     ; $02
player_y:    .res 1     ; $03
facing:      .res 1     ; $04
cur_scene:   .res 1     ; $05
in_text:     .res 1     ; $06 nonzero while a text box is open
cur_trigger: .res 1     ; $07 trigger the player stands in (1-based, 0 = none)
mus_song:    .res 1     ; $08 song playing ($FF = none)
mus_on:      .res 1     ; $09 nonzero while the music player runs
; music player state, one entry per channel at 0, 2, 4, 6
; (pulse 1, pulse 2, triangle, noise); used only by the NMI once mus_on is set
mus_ptr:     .res 8
mus_start:   .res 8
mus_timer:   .res 8
mus_ctrl:    .res 8
mus_loop:    .res 1
mus_note:    .res 1
pressed:     .res 1     ; buttons that went down this frame
moving:      .res 1
anim:        .res 1
ptr:         .res 2
tmp:         .res 1
tmp2:        .res 1
count:       .res 1
test_px:     .res 1     ; candidate player position for collision tests
test_py:     .res 1
pt_x:        .res 1     ; point being tested
pt_y:        .res 1
feet_l:      .res 1
feet_r:      .res 1
feet_t:      .res 1
feet_b:      .res 1
ax:          .res 1
ay:          .res 1
scene_nt:    .res 2     ; current scene's data
scene_spr:   .res 2
actors:      .res 2
exits:       .res 2
text_ptr:    .res 2
pages:       .res 1
text_row:    .res 1     ; text box: row being drawn
line_row:    .res 1
line_col:    .res 1     ; first column of a line
line_len:    .res 1     ; source bytes in a line
line_left:   .res 1
num:         .res 1     ; number being printed
num_place:   .res 1
num_started: .res 1
choice_n:    .res 1     ; answers in a choice
choice_i:    .res 1     ; answer the cursor is on
actor_n:     .res 1     ; actors in this scene
act_i:       .res 1     ; loop counter for draw_actors
ignore_actor:.res 1     ; actor being moved ($FF = the player)
act_move:    .res 1     ; actor a script is moving
move_tx:     .res 1     ; where a script is walking the player
move_ty:     .res 1
rng:         .res 1     ; random number state
oam_save:    .res 1
job_len:     .res 1     ; VRAM job for the next NMI: up to 32 bytes
job_addr:    .res 2
triggers:    .res 2
script_ptr:  .res 2
vec:         .res 2     ; jump vector for script opcodes

.segment "OAM"
oam: .res 256           ; shadow OAM, copied to the PPU every NMI

.segment "BSS"
job_buf: .res 32
flags:   .res 8         ; 64 flags, cleared at power-on ($0320)
vars:    .res 32        ; 32 variables, cleared at power-on ($0328)
act_x:     .res MAX_ACTORS
act_y:     .res MAX_ACTORS
act_tile:  .res MAX_ACTORS
act_attr:  .res MAX_ACTORS
act_flags: .res MAX_ACTORS
act_face:  .res MAX_ACTORS
act_anim:  .res MAX_ACTORS
act_tx:    .res MAX_ACTORS
act_ty:    .res MAX_ACTORS
act_hx:    .res MAX_ACTORS  ; home: where it started in this scene
act_hy:    .res MAX_ACTORS
act_timer: .res MAX_ACTORS  ; frames until a wanderer's next step

.segment "CODE"

reset:
    sei
    cld
    ldx #$40
    stx APUFRAME        ; no APU frame IRQs
    ldx #$FF
    txs
    inx                 ; X = 0
    stx PPUCTRL         ; NMI off
    stx PPUMASK         ; rendering off
    stx $4010           ; no DMC IRQs

    bit PPUSTATUS
@vblank1:               ; first wait for vblank: PPU warming up
    bit PPUSTATUS
    bpl @vblank1

    txa                 ; A = 0
@clear_ram:
    sta $0000,x
    sta $0100,x
    sta $0300,x
    sta $0400,x
    sta $0500,x
    sta $0600,x
    sta $0700,x
    inx
    bne @clear_ram

@vblank2:               ; second wait: PPU is ready
    bit PPUSTATUS
    bpl @vblank2

    lda #$A5
    sta rng
    lda #$FF
    sta mus_song
    jsr silence_all
    lda #$0F
    sta $4015           ; pulse 1, pulse 2, triangle and noise on
.if MAPPER = 2
    jsr load_chr_ram
.endif
    jsr load_palette
    lda #START_X
    sta player_x
    lda #START_Y
    sta player_y
    lda #START_SCENE
    jsr load_scene      ; also turns the screen on

main_loop:
    jsr wait_frame
    jsr read_joypad
    lda pressed
    and #BTN_A
    beq @no_talk
    jsr try_talk
@no_talk:
    jsr move_player
    jsr update_actors
    jsr draw_player
    jsr draw_actors
    jsr check_exits
    bcs @moved_scene        ; a new scene starts outside every trigger
    jsr check_triggers
@moved_scene:
    jmp main_loop

wait_frame:
    lda nmi_count
@wait:
    cmp nmi_count
    beq @wait
    rts

read_joypad:            ; buttons = A B Select Start Up Down Left Right
    lda buttons
    sta tmp
    lda #1
    sta JOY1
    sta buttons         ; the 1 falls out into carry after 8 reads
    lsr a
    sta JOY1
@loop:
    lda JOY1
    lsr a
    rol buttons
    bcc @loop
    lda tmp             ; pressed = buttons that were up last frame
    eor #$FF
    and buttons
    sta pressed
    rts

; ---------------------------------------------------------------------------
; Banks

; A = bank to map at $8000 (UxROM; nothing to do on NROM). Clobbers X.
set_bank:
.if MAPPER = 2
    tax
    sta bank_table,x    ; write a ROM byte equal to the value (bus conflicts)
.endif
    rts

.if MAPPER = 2
; Copy the 8 KB of tiles from the start of bank 0 into CHR-RAM.
load_chr_ram:
    lda #0
    jsr set_bank
    bit PPUSTATUS
    lda #$00
    sta PPUADDR
    sta PPUADDR
    lda #<chr_data
    sta ptr
    lda #>chr_data
    sta ptr+1
    ldx #32             ; 32 x 256 bytes
    ldy #0
@loop:
    lda (ptr),y
    sta PPUDATA
    iny
    bne @loop
    inc ptr+1
    dex
    bne @loop
    rts
.endif

; ---------------------------------------------------------------------------
; Scenes

load_palette:
    bit PPUSTATUS
    lda #$3F
    sta PPUADDR
    lda #$00
    sta PPUADDR
    ldx #0
@loop:
    lda palette_data,x
    sta PPUDATA
    inx
    cpx #32
    bne @loop
    rts

; A = scene number. Blanks the screen, draws the scene, turns the screen on.
load_scene:
    sta cur_scene
    lda #0
    sta PPUCTRL         ; NMI off while we own the PPU
    sta PPUMASK         ; rendering off
    sta job_len
    ldx cur_scene
    lda scene_bank,x    ; the scene's data, scripts and text live here
    jsr set_bank
    ldx cur_scene
    lda scene_nt_lo,x
    sta scene_nt
    lda scene_nt_hi,x
    sta scene_nt+1
    lda scene_spr_lo,x
    sta scene_spr
    lda scene_spr_hi,x
    sta scene_spr+1
    lda scene_act_lo,x
    sta actors
    lda scene_act_hi,x
    sta actors+1
    lda scene_exit_lo,x
    sta exits
    lda scene_exit_hi,x
    sta exits+1
    lda scene_trig_lo,x
    sta triggers
    lda scene_trig_hi,x
    sta triggers+1

    bit PPUSTATUS       ; 1024 bytes to $2000: tiles and attributes
    lda #$20
    sta PPUADDR
    lda #$00
    sta PPUADDR
    lda scene_nt
    sta ptr
    lda scene_nt+1
    sta ptr+1
    ldx #4
    ldy #0
@nt:
    lda (ptr),y
    sta PPUDATA
    iny
    bne @nt
    inc ptr+1
    dex
    bne @nt

    jsr init_actors
    jsr load_scene_sprites
    jsr draw_player
    jsr trigger_here        ; arriving inside a trigger doesn't fire it
    sta cur_trigger

    bit PPUSTATUS
@vblank:
    bit PPUSTATUS
    bpl @vblank
    lda #0
    sta OAMADDR
    lda #>oam
    sta OAMDMA
    lda #0
    sta PPUSCROLL
    sta PPUSCROLL
    lda #CTRL_VALUE
    sta PPUCTRL
    lda #MASK_VALUE
    sta PPUMASK

    ldx cur_scene       ; the scene's music
    lda scene_music,x
    cmp #MUSIC_KEEP
    beq @keep_music
    jsr play_song
@keep_music:
    ldx cur_scene           ; and its start script
    lda scene_start_lo,x
    sta script_ptr
    lda scene_start_hi,x
    sta script_ptr+1
    jmp run_script

; Copy the scene's actors from ROM into the act_* arrays.
init_actors:
    ldy #0
    lda (actors),y
    sta actor_n
    iny
    ldx #0
@loop:
    cpx actor_n
    beq @done
    lda (actors),y
    sta act_x,x
    sta act_hx,x
    iny
    lda (actors),y
    sta act_y,x
    sta act_hy,x
    iny
    lda (actors),y
    sta act_tile,x
    iny
    lda (actors),y
    sta act_attr,x
    iny
    lda (actors),y
    sta act_flags,x
    iny
    lda (actors),y
    sta act_face,x
    iny
    iny
    iny                     ; the script pointer stays in ROM
    lda #0
    sta act_anim,x
    jsr random
    and #63
    clc
    adc #20
    sta act_timer,x
    inx
    jmp @loop
@done:
    rts

; Fill OAM slots 4-63: actors (4 sprites each), then the scene's sprites.
load_scene_sprites:
    lda #$FF
    ldx #16
@hide:
    sta oam,x
    inx
    bne @hide
    jsr draw_actors
    lda actor_n             ; the scene's sprites go after the actors
    asl a
    asl a
    asl a
    asl a
    clc
    adc #16
    tax
    ldy #0
    lda (scene_spr),y
    beq @done
    asl a
    asl a
    sta count               ; bytes to copy
    iny
@copy:
    lda (scene_spr),y
    sta oam,x
    inx
    iny
    dec count
    bne @copy
@done:
    rts

; Write every actor's 4 sprites to OAM from slot 4 (hidden ones off screen).
draw_actors:
    lda #0
    sta act_i
@loop:
    ldy act_i
    cpy actor_n
    beq @done
    tya
    asl a
    asl a
    asl a
    asl a
    clc
    adc #16
    tax                     ; X = OAM offset
    lda act_flags,y
    and #AF_HIDDEN
    bne @hidden
    lda act_x,y
    sta ax
    lda act_y,y
    sta ay
    lda act_tile,y
    sta tmp
    lda act_flags,y
    and #AF_SHEET
    beq @picture
    stx oam_save            ; walk sheet: pick the frame like the player's
    ldx act_face,y
    lda face_offset,x
    clc
    adc tmp
    sta tmp
    lda act_flags,y
    and #AF_WALKING
    beq @standing
    lda act_anim,y
    and #$08
    lsr a
    lsr a
    clc
    adc tmp
    sta tmp
@standing:
    ldx oam_save
@picture:
    lda act_attr,y
    sta tmp2
    lda act_face,y
    cmp #FACE_LEFT
    bne @put
    lda tmp2
    ora #$40                ; facing left: mirrored
    sta tmp2
@put:
    jsr put_meta
    inc act_i
    jmp @loop
@hidden:
    lda #$FF
    sta oam,x
    sta oam+4,x
    sta oam+8,x
    sta oam+12,x
    inc act_i
    jmp @loop
@done:
    rts

; Move wanderers and anyone walking somewhere. X = actor in the helpers.
update_actors:
    ldx #0
@loop:
    cpx actor_n
    beq @done
    lda act_flags,x
    and #AF_HIDDEN
    bne @next
    lda act_flags,x
    and #AF_WALKING
    bne @walk
    lda act_flags,x
    and #AF_WANDER
    beq @next
    dec act_timer,x
    bne @next
    jsr wander_step
    jmp @next
@walk:
    jsr step_actor
@next:
    inx
    jmp @loop
@done:
    rts

; Choose a random step of 16 pixels for wanderer X, staying near home.
wander_step:
    jsr random
    and #63
    clc
    adc #40
    sta act_timer,x         ; next decision in 40-103 frames
    jsr random
    and #3
    tay
    lda act_x,x
    clc
    adc wander_dx,y
    sta tmp
    lda act_y,x
    clc
    adc wander_dy,y
    sta tmp2
    lda tmp                 ; within WANDER_RANGE of home?
    sec
    sbc act_hx,x
    clc
    adc #WANDER_RANGE
    cmp #WANDER_RANGE * 2 + 1
    bcs @stay
    lda tmp2
    sec
    sbc act_hy,x
    clc
    adc #WANDER_RANGE
    cmp #WANDER_RANGE * 2 + 1
    bcs @stay
    lda tmp                 ; and on screen?
    cmp #241
    bcs @stay
    lda tmp2
    cmp #8
    bcc @stay
    cmp #224
    bcs @stay
    lda tmp
    sta act_tx,x
    lda tmp2
    sta act_ty,x
    lda act_flags,x
    ora #AF_WALKING
    sta act_flags,x
@stay:
    rts

; One pixel towards actor X's target (x first, then y). A wanderer stops at
; walls, the player and other actors; a scripted move goes through. X kept.
step_actor:
    lda act_x,x
    cmp act_tx,x
    beq @vertical
    bcc @right
    lda #FACE_LEFT
    sta act_face,x
    lda act_x,x
    sec
    sbc #1
    ldy act_y,x
    jmp @try
@right:
    lda #FACE_RIGHT
    sta act_face,x
    lda act_x,x
    clc
    adc #1
    ldy act_y,x
    jmp @try
@vertical:
    lda act_y,x
    cmp act_ty,x
    beq @stop
    bcc @down
    lda #FACE_UP
    sta act_face,x
    ldy act_y,x
    dey
    lda act_x,x
    jmp @try
@down:
    lda #FACE_DOWN
    sta act_face,x
    ldy act_y,x
    iny
    lda act_x,x
@try:                       ; A = new x, Y = new y
    sta test_px
    sty test_py
    lda act_flags,x
    and #AF_SCRIPTED
    bne @go
    stx ignore_actor
    jsr box_blocked
    ldx ignore_actor
    bcs @stop
@go:
    lda test_px
    sta act_x,x
    lda test_py
    sta act_y,x
    inc act_anim,x
    rts
@stop:
    lda act_flags,x
    and #<~(AF_WALKING | AF_SCRIPTED)
    sta act_flags,x
    lda #0
    sta act_anim,x
    rts

; A = next random number (8-bit LFSR).
random:
    lda rng
    asl a
    bcc @done
    eor #$1D
@done:
    sta rng
    rts

; Write a 16x16 sprite (tiles tmp, +1, +16, +17, attr tmp2) at (ax, ay)
; to OAM at offset X, and move X on by 16. Attribute bit $40 mirrors it.
put_meta:
    lda ay
    sec
    sbc #1
    sta oam+0,x
    sta oam+4,x
    clc
    adc #8
    sta oam+8,x
    sta oam+12,x
    lda tmp
    sta oam+1,x
    clc
    adc #1
    sta oam+5,x
    adc #15
    sta oam+9,x
    adc #1
    sta oam+13,x
    lda tmp2
    sta oam+2,x
    sta oam+6,x
    sta oam+10,x
    sta oam+14,x
    lda ax
    sta oam+3,x
    sta oam+11,x
    clc
    adc #8
    sta oam+7,x
    sta oam+15,x
    lda tmp2
    and #$40
    beq @next
    lda oam+1,x             ; mirrored: left and right tiles swap
    ldy oam+5,x
    sta oam+5,x
    tya
    sta oam+1,x
    lda oam+9,x
    ldy oam+13,x
    sta oam+13,x
    tya
    sta oam+9,x
@next:
    txa
    clc
    adc #16
    tax
    rts

; pt_x, pt_y = the tile under the middle of the player's feet.
feet_tile:
    lda player_x
    clc
    adc #8
    lsr a
    lsr a
    lsr a
    sta pt_x
    lda player_y
    clc
    adc #12
    lsr a
    lsr a
    lsr a
    sta pt_y
    rts

; ptr = a list (count, then records starting x0, y0, x1, y1 in tiles),
; tmp = record size. Returns A = 1-based number of the first record that
; contains tile (pt_x, pt_y), or 0, and Y = that record's offset.
find_rect:
    ldy #0
    lda (ptr),y
    sta count
    lda #0
    sta tmp2
    iny
@loop:
    lda tmp2
    cmp count
    beq @none
    inc tmp2
    lda pt_x
    cmp (ptr),y             ; column >= x0?
    bcc @skip
    iny
    lda pt_y
    cmp (ptr),y             ; row >= y0?
    dey
    bcc @skip
    iny
    iny
    lda (ptr),y
    dey
    dey
    cmp pt_x                ; x1 >= column?
    bcc @skip
    iny
    iny
    iny
    lda (ptr),y
    dey
    dey
    dey
    cmp pt_y                ; y1 >= row?
    bcc @skip
    lda tmp2
    rts
@skip:
    tya
    clc
    adc tmp
    tay
    jmp @loop
@none:
    lda #0
    rts

; If the middle of the player's feet is in an exit, go through it.
; Carry set if the scene changed.
check_exits:
    jsr feet_tile
    lda exits
    sta ptr
    lda exits+1
    sta ptr+1
    lda #EXIT_SIZE
    sta tmp
    jsr find_rect
    bne @take
    clc
    rts
@take:
    iny
    iny
    iny
    iny
    lda (ptr),y             ; destination scene
    pha
    iny
    lda (ptr),y
    sta player_x
    iny
    lda (ptr),y
    sta player_y
    pla
    jsr load_scene
    sec
    rts

; A = 1-based number of the trigger under the player's feet (0 = none),
; Y = its record offset in (ptr).
trigger_here:
    jsr feet_tile
    lda triggers
    sta ptr
    lda triggers+1
    sta ptr+1
    lda #TRIG_SIZE
    sta tmp
    jmp find_rect

; Run a trigger's script when the player steps into it.
check_triggers:
    jsr trigger_here
    cmp cur_trigger
    beq @same
    sta cur_trigger
    cmp #0
    beq @same
    iny
    iny
    iny
    iny
    lda (ptr),y
    sta script_ptr
    iny
    lda (ptr),y
    sta script_ptr+1
    jmp run_script
@same:
    rts

; ---------------------------------------------------------------------------
; Player

move_player:
    lda #PLAYER_ID
    sta ignore_actor
    lda #0
    sta moving

    lda buttons             ; --- horizontal
    and #BTN_RIGHT
    beq @check_left
    lda #FACE_RIGHT
    sta facing
    inc moving
    lda player_x
    cmp #240
    bcs @vertical
    clc
    adc #1
    jmp @try_x
@check_left:
    lda buttons
    and #BTN_LEFT
    beq @vertical
    lda #FACE_LEFT
    sta facing
    inc moving
    lda player_x
    beq @vertical
    sec
    sbc #1
@try_x:
    sta test_px
    lda player_y
    sta test_py
    jsr box_blocked
    bcs @vertical
    lda test_px
    sta player_x

@vertical:                  ; --- vertical (wins the facing when diagonal)
    lda buttons
    and #BTN_DOWN
    beq @check_up
    lda #FACE_DOWN
    sta facing
    inc moving
    lda player_y
    cmp #223
    bcs @done
    clc
    adc #1
    jmp @try_y
@check_up:
    lda buttons
    and #BTN_UP
    beq @done
    lda #FACE_UP
    sta facing
    inc moving
    lda player_y
    cmp #9
    bcc @done
    sec
    sbc #1
@try_y:
    sta test_py
    lda player_x
    sta test_px
    jsr box_blocked
    bcs @done
    lda test_py
    sta player_y
@done:
    lda moving
    beq @still
    inc anim
    rts
@still:
    lda #0
    sta anim
    rts

; Carry set if a player at (test_px, test_py) would overlap a solid tile or
; an actor.
box_blocked:
    lda test_px
    clc
    adc #HIT_L
    sta feet_l
    sta pt_x
    adc #(HIT_R - HIT_L)
    sta feet_r
    lda test_py
    clc
    adc #HIT_T
    sta feet_t
    sta pt_y
    adc #(HIT_B - HIT_T)
    sta feet_b
    jsr point_solid         ; top-left
    bcs @hit
    lda feet_r
    sta pt_x
    jsr point_solid         ; top-right
    bcs @hit
    lda feet_b
    sta pt_y
    jsr point_solid         ; bottom-right
    bcs @hit
    lda feet_l
    sta pt_x
    jsr point_solid         ; bottom-left
    bcs @hit
    jmp actor_overlap
@hit:
    rts

; Carry set if the feet box (feet_l..feet_r, feet_t..feet_b) overlaps a
; shown actor other than ignore_actor, or the player when an actor is moving.
actor_overlap:
    ldx #0
@loop:
    cpx actor_n
    beq @player
    cpx ignore_actor
    beq @next
    lda act_flags,x
    and #AF_HIDDEN
    bne @next
    lda act_x,x
    sta ax
    lda act_y,x
    sta ay
    jsr body_hit
    bcs @hit
@next:
    inx
    jmp @loop
@player:
    lda ignore_actor
    cmp #PLAYER_ID
    beq @none               ; it's the player who is moving
    lda player_x
    sta ax
    lda player_y
    sta ay
    jmp body_hit
@none:
    clc
@hit:
    rts

; Carry set if a 16x16 body at (ax, ay) (solid from ACTOR_TOP down) overlaps
; the feet box. Keeps X.
body_hit:
    lda ax
    cmp feet_r
    beq @x_ok
    bcs @miss               ; body starts right of the feet
@x_ok:
    clc
    adc #15
    cmp feet_l
    bcc @miss               ; body ends left of the feet
    lda ay
    clc
    adc #ACTOR_TOP
    cmp feet_b
    beq @y_ok
    bcs @miss               ; body starts below the feet
@y_ok:
    lda ay
    clc
    adc #15
    cmp feet_t
    bcc @miss               ; body ends above the feet
    sec
    rts
@miss:
    clc
    rts

; Carry set if the BG tile under pixel (pt_x, pt_y) is solid. Clobbers A, Y.
point_solid:
    lda #0
    sta ptr+1
    lda pt_y
    and #$F8                ; row * 8
    asl a
    rol ptr+1
    asl a
    rol ptr+1               ; row * 32
    sta ptr
    lda pt_x
    lsr a
    lsr a
    lsr a                   ; column
    ora ptr                 ; low 5 bits of row*32 are zero
    clc
    adc scene_nt
    sta ptr
    lda ptr+1
    adc scene_nt+1
    sta ptr+1
    ldy #0
    lda (ptr),y             ; tile number
    tay
    lda solid_table,y
    lsr a                   ; bit 0 -> carry
    rts

; Write the player's 4 sprites to OAM slots 0-3.
draw_player:
    ldx facing
    lda face_offset,x
    clc
    adc #PLAYER_TILE
    sta tmp
    lda anim                ; walk frame: switch every 8 frames
    and #$08
    lsr a
    lsr a                   ; 0 or 2 tiles on
    clc
    adc tmp
    sta tmp

    lda #PLAYER_ATTR
    cpx #FACE_LEFT
    bne @no_flip
    ora #$40                ; mirror horizontally
@no_flip:
    sta oam+2
    sta oam+6
    sta oam+10
    sta oam+14

    ldy player_y
    dey                     ; sprites appear one line below their OAM Y
    sty oam+0
    sty oam+4
    tya
    clc
    adc #8
    sta oam+8
    sta oam+12

    lda player_x
    sta oam+3
    sta oam+11
    clc
    adc #8
    sta oam+7
    sta oam+15

    lda tmp
    cpx #FACE_LEFT
    beq @mirrored
    sta oam+1               ; top-left     = t
    clc
    adc #1
    sta oam+5               ; top-right    = t+1
    adc #15
    sta oam+9               ; bottom-left  = t+16
    adc #1
    sta oam+13              ; bottom-right = t+17
    rts
@mirrored:
    sta oam+5               ; mirrored: left and right halves swap
    clc
    adc #1
    sta oam+1
    adc #15
    sta oam+13
    adc #1
    sta oam+9
    rts

; ---------------------------------------------------------------------------
; Talking

; A was pressed: if an actor is just in front of the player, it turns to
; face them (if it has a walk sheet) and its script runs.
try_talk:
    ldx facing
    lda player_x
    clc
    adc probe_dx,x
    sta pt_x
    lda player_y
    clc
    adc probe_dy,x
    sta pt_y
    ldx #0
@loop:
    cpx actor_n
    beq @none
    lda act_flags,x
    and #AF_HIDDEN
    bne @next
    lda pt_x
    sec
    sbc act_x,x
    cmp #16
    bcs @next               ; outside 0-15 (a borrow wraps to 128+)
    lda pt_y
    sec
    sbc act_y,x
    cmp #16
    bcs @next
    lda act_flags,x         ; found one
    and #AF_SHEET
    beq @script
    ldy facing
    lda face_opposite,y
    sta act_face,x
    stx act_move
    jsr draw_actors
    ldx act_move
@script:
    txa                     ; its script pointer is at 1 + X*8 + 6
    asl a
    asl a
    asl a
    clc
    adc #7
    tay
    lda (actors),y
    sta script_ptr
    iny
    lda (actors),y
    sta script_ptr+1
    jmp run_script
@next:
    inx
    jmp @loop
@none:
    rts

; Show each page of the text at text_ptr in a text box, waiting for A after
; each, then put the scene back. Runs its own frame loop.
show_text:
    jsr open_box
    ldy #0
    lda (text_ptr),y
    sta pages
    jsr next_text_byte
    lda #2
    sta line_col
    lda #LINE_CHARS
    sta line_len
@page:
    lda #BOX_TEXT
    sta text_row
@line:
    lda text_row
    jsr put_line
    inc text_row
    inc text_row
    lda text_row
    cmp #BOX_TEXT + PAGE_LINES * 2
    bne @line
    jsr wait_a
    dec pages
    bne @page
    jmp close_box

wait_a:
    jsr wait_frame
    jsr read_joypad
    lda pressed
    and #BTN_A
    beq wait_a
    rts

; Draw the empty text box (one row per frame) and hide sprites under it.
open_box:
    inc in_text
    jsr hide_box_sprites

    lda #BOX_TL             ; frame
    ldx #BOX_T
    ldy #BOX_TR
    jsr make_row
    lda #BOX_TOP
    jsr queue_row
    lda #BOX_TOP + 1
    sta text_row
@sides:
    lda #BOX_L
    ldx #TILE_SPACE
    ldy #BOX_R
    jsr make_row
    lda text_row
    jsr queue_row
    inc text_row
    lda text_row
    cmp #BOX_BOTTOM
    bne @sides
    lda #BOX_BL
    ldx #BOX_B
    ldy #BOX_BR
    jsr make_row
    lda #BOX_BOTTOM
    jsr queue_row

    lda #$FF                ; box area uses BG palette 3
    ldx #BOX_ATTR_LEN - 1
@attr:
    sta job_buf,x
    dex
    bpl @attr
    lda #<BOX_ATTR_ADDR
    sta job_addr
    lda #>BOX_ATTR_ADDR
    sta job_addr+1
    lda #BOX_ATTR_LEN
    jmp queue_job

; Put the scene's rows, attributes and sprites back after a text box.
close_box:
    lda #BOX_TOP
    sta text_row
@restore:
    lda text_row
    jsr copy_scene_row
    lda text_row
    jsr queue_row
    inc text_row
    lda text_row
    cmp #BOX_BOTTOM + 1
    bne @restore
    lda scene_nt            ; and its attributes
    clc
    adc #<(BOX_ATTR_ADDR - $2000)
    sta ptr
    lda scene_nt+1
    adc #>(BOX_ATTR_ADDR - $2000)
    sta ptr+1
    ldy #BOX_ATTR_LEN - 1
@attr_back:
    lda (ptr),y
    sta job_buf,y
    dey
    bpl @attr_back
    lda #<BOX_ATTR_ADDR
    sta job_addr
    lda #>BOX_ATTR_ADDR
    sta job_addr+1
    lda #BOX_ATTR_LEN
    jsr queue_job

    jsr load_scene_sprites
    lda #0
    sta in_text
    sta pressed
    rts

; Draw line_len bytes of text from text_ptr on box row A, starting at
; column line_col, and move text_ptr past them. A byte below VAR_MARK_END
; prints that variable as a number; anything past column 29 is dropped
; (only padding spaces can reach it).
put_line:
    sta line_row
    lda #BOX_L
    ldx #TILE_SPACE
    ldy #BOX_R
    jsr make_row
    ldx line_col            ; X = column being written
    lda line_len
    sta line_left
@char:
    ldy #0
    lda (text_ptr),y
    cmp #VAR_MARK_END
    bcs @plain
    jsr put_number
    jmp @next
@plain:
    cpx #30
    bcs @next
    sta job_buf,x
    inx
@next:
    jsr next_text_byte
    dec line_left
    bne @char
    lda line_row
    jmp queue_row

; Write variable A in decimal at job_buf+X, without leading zeros; X moves on.
put_number:
    tay
    lda vars,y
    sta num
    lda #0
    sta num_started
    lda #100
    jsr put_digit
    lda #10
    jsr put_digit
    inc num_started         ; always show the ones digit
    lda #1
put_digit:                  ; A = place value
    sta num_place
    ldy #0
@count:
    lda num
    cmp num_place
    bcc @counted
    sbc num_place
    sta num
    iny
    bne @count
@counted:
    tya
    bne @print
    lda num_started
    beq @done               ; a leading zero
@print:
    inc num_started
    tya
    clc
    adc #TILE_0
    cpx #30
    bcs @done
    sta job_buf,x
    inx
@done:
    rts

next_text_byte:
    inc text_ptr
    bne @done
    inc text_ptr+1
@done:
    rts

; Hide sprites that would cover the text box (OAM Y at or below its top).
hide_box_sprites:
    ldx #0
@loop:
    lda oam,x
    cmp #BOX_SPRITE_Y
    bcc @keep
    lda #$FF
    sta oam,x
@keep:
    inx
    inx
    inx
    inx
    bne @loop
    rts

; job_buf = A, then 30 x X, then Y (one nametable row).
make_row:
    sta job_buf
    sty job_buf+31
    txa
    ldx #30
@loop:
    sta job_buf,x
    dex
    bne @loop
    rts

; job_buf = row A of the current scene.
copy_scene_row:
    ldx #0
    stx ptr+1
    asl a
    asl a
    asl a
    asl a
    rol ptr+1
    asl a
    rol ptr+1               ; row * 32
    clc
    adc scene_nt
    sta ptr
    lda ptr+1
    adc scene_nt+1
    sta ptr+1
    ldy #31
@loop:
    lda (ptr),y
    sta job_buf,y
    dey
    bpl @loop
    rts

; Send job_buf to nametable row A in the next vblank and wait for it.
queue_row:
    pha
    lsr a
    lsr a
    lsr a
    ora #$20
    sta job_addr+1
    pla
    asl a
    asl a
    asl a
    asl a
    asl a
    sta job_addr
    lda #32
queue_job:                  ; A = length; job_addr already set
    sta job_len
    jmp wait_frame

; ---------------------------------------------------------------------------
; Scripts: bytecode at script_ptr, run until OP_END. The player waits.

run_script:
    ldy #0
    lda (script_ptr),y
    cmp #OP_COUNT
    bcs @stop               ; unknown opcode: stop rather than crash
    asl a
    tax
    lda op_table,x
    sta vec
    lda op_table+1,x
    sta vec+1
    jmp (vec)
@stop:
    rts

; move script_ptr on by A bytes and run the next command
script_next:
    clc
    adc script_ptr
    sta script_ptr
    bcc run_script
    inc script_ptr+1
    jmp run_script

; script_ptr = the 2-byte pointer at offset Y
script_goto:
    lda (script_ptr),y
    tax
    iny
    lda (script_ptr),y
    sta script_ptr+1
    stx script_ptr
    jmp run_script

op_end:
    rts

op_text:
    ldy #1
    lda (script_ptr),y
    sta text_ptr
    iny
    lda (script_ptr),y
    sta text_ptr+1
    jsr show_text
    lda #3
    jmp script_next

op_set:
    jsr flag_bit
    ora flags,x
    sta flags,x
    lda #2
    jmp script_next

op_clear:
    jsr flag_bit
    eor #$FF
    and flags,x
    sta flags,x
    lda #2
    jmp script_next

op_if:
    jsr flag_bit
    and flags,x
    beq @else
    lda #4
    jmp script_next
@else:
    ldy #2
    jmp script_goto

op_jump:
    ldy #1
    jmp script_goto

op_scene:
    ldy #2
    lda (script_ptr),y
    sta player_x
    iny
    lda (script_ptr),y
    sta player_y
    ldy #1
    lda (script_ptr),y
    jmp load_scene          ; ends the script: the rest is in the old scene's bank

op_music:
    ldy #1
    lda (script_ptr),y
    jsr play_song
    lda #2
    jmp script_next

op_wait:
    ldy #1
    lda (script_ptr),y
    sta count
@loop:
    jsr wait_frame
    dec count
    bne @loop
    lda #2
    jmp script_next

op_setvar:
    ldy #1
    lda (script_ptr),y
    tax
    iny
    lda (script_ptr),y
    sta vars,x
    lda #3
    jmp script_next

op_addvar:
    ldy #1
    lda (script_ptr),y
    tax
    iny
    lda (script_ptr),y
    clc
    adc vars,x
    bcc @store
    lda #255                ; stop at 255
@store:
    sta vars,x
    lda #3
    jmp script_next

op_subvar:
    ldy #1
    lda (script_ptr),y
    tax
    iny
    lda vars,x
    sec
    sbc (script_ptr),y
    bcs @store
    lda #0                  ; stop at 0
@store:
    sta vars,x
    lda #3
    jmp script_next

; variable, test (0 =, 1 !=, 2 <, 3 >=, 4 >, 5 <=), value, else pointer
op_ifvar:
    ldy #1
    lda (script_ptr),y
    tax
    lda vars,x
    ldy #3
    cmp (script_ptr),y
    beq @equal
    bcc @less
    lda #4                  ; greater
    bne @compared
@equal:
    lda #2
    bne @compared
@less:
    lda #1
@compared:
    sta tmp
    ldy #2
    lda (script_ptr),y
    tax
    lda test_masks,x
    and tmp
    beq @else
    lda #6
    jmp script_next
@else:
    ldy #4
    jmp script_goto

; Show a question and answers; Up/Down move the cursor, A picks one and
; the script carries on at that answer's blocks.
op_choice:
    ldy #1
    lda (script_ptr),y
    sta choice_n
    lda script_ptr          ; the lines start after the count
    clc
    adc #2
    sta text_ptr
    lda script_ptr+1
    adc #0
    sta text_ptr+1
    jsr open_box
    lda #2
    sta line_col
    lda #LINE_CHARS
    sta line_len
    lda #BOX_TEXT
    jsr put_line            ; the question (blank if none)
    lda #CHOICE_COL
    sta line_col
    lda #OPTION_CHARS
    sta line_len
    lda #0
    sta choice_i
@answer:
    lda choice_i
    clc
    adc #CHOICE_TOP
    jsr put_line
    inc choice_i
    lda choice_i
    cmp choice_n
    bne @answer             ; text_ptr is now at the answers' pointers
    lda #0
    sta choice_i
    jsr draw_cursor
@input:
    jsr wait_frame
    jsr read_joypad
    lda pressed
    and #BTN_A
    bne @chosen
    lda pressed
    and #BTN_DOWN
    beq @not_down
    lda choice_i
    clc
    adc #1
    cmp choice_n
    bcs @input              ; already on the last answer
    jsr erase_cursor
    inc choice_i
    jsr draw_cursor
    jmp @input
@not_down:
    lda pressed
    and #BTN_UP
    beq @input
    lda choice_i
    beq @input              ; already on the first answer
    jsr erase_cursor
    dec choice_i
    jsr draw_cursor
    jmp @input
@chosen:
    jsr close_box
    lda choice_i
    asl a
    tay
    lda (text_ptr),y
    tax
    iny
    lda (text_ptr),y
    sta script_ptr+1
    stx script_ptr
    jmp run_script

draw_cursor:
    lda #TILE_CURSOR
    bne put_cursor
erase_cursor:
    lda #TILE_SPACE
put_cursor:                 ; A = tile, at the current answer's row
    sta job_buf
    lda choice_i
    clc
    adc #CHOICE_TOP
    pha
    lsr a
    lsr a
    lsr a
    ora #$20
    sta job_addr+1
    pla
    asl a
    asl a
    asl a
    asl a
    asl a
    ora #CHOICE_COL - 2
    sta job_addr
    lda #1
    jmp queue_job

; actor, x, y: walk an actor (or the player) there, waiting until it arrives
op_move:
    ldy #1
    lda (script_ptr),y
    cmp #PLAYER_ID
    beq @player
    tax
    iny
    lda (script_ptr),y
    sta act_tx,x
    iny
    lda (script_ptr),y
    sta act_ty,x
    lda act_flags,x
    ora #AF_WALKING | AF_SCRIPTED
    sta act_flags,x
    stx act_move
@actor_walk:
    ldx act_move
    jsr step_actor
    jsr draw_actors
    jsr wait_frame
    ldx act_move
    lda act_flags,x
    and #AF_WALKING
    bne @actor_walk
    jsr draw_actors
    lda #4
    jmp script_next
@player:
    iny
    lda (script_ptr),y
    sta move_tx
    iny
    lda (script_ptr),y
    sta move_ty
@player_walk:
    jsr step_player
    php
    jsr draw_player
    jsr wait_frame
    plp
    bcc @player_walk
    lda #4
    jmp script_next

; One pixel of a scripted player walk. Carry set once there.
step_player:
    lda player_x
    cmp move_tx
    beq @vertical
    bcc @right
    dec player_x
    lda #FACE_LEFT
    bne @stepped
@right:
    inc player_x
    lda #FACE_RIGHT
    bne @stepped
@vertical:
    lda player_y
    cmp move_ty
    beq @there
    bcc @down
    dec player_y
    lda #FACE_UP
    bne @stepped
@down:
    inc player_y
    lda #FACE_DOWN
@stepped:
    sta facing
    inc anim
    clc
    rts
@there:
    lda #0
    sta anim
    sec
    rts

; actor, direction
op_face:
    ldy #2
    lda (script_ptr),y
    pha
    dey
    lda (script_ptr),y
    cmp #PLAYER_ID
    bne @actor
    pla
    sta facing
    jsr draw_player
    jmp @done
@actor:
    tax
    pla
    sta act_face,x
    jsr draw_actors
@done:
    lda #3
    jmp script_next

; actor, 0 = hide / 1 = show
op_show:
    ldy #1
    lda (script_ptr),y
    tax
    iny
    lda (script_ptr),y
    bne @show
    lda act_flags,x
    ora #AF_HIDDEN
    bne @store
@show:
    lda act_flags,x
    and #<~AF_HIDDEN
@store:
    sta act_flags,x
    jsr draw_actors
    lda #3
    jmp script_next

; flag number at script offset 1 -> X = byte in flags, A = its bit
flag_bit:
    ldy #1
    lda (script_ptr),y
    and #7
    tax
    lda bit_mask,x
    pha
    lda (script_ptr),y
    lsr a
    lsr a
    lsr a
    and #7
    tax
    pla
    rts

; ---------------------------------------------------------------------------
; Music. play_song runs from the main code; music_update runs in the NMI.

; A = song number, or $FF to stop. Leaves a song alone if it's already playing.
play_song:
    cmp #MUSIC_STOP
    beq stop_music
    cmp #SONG_COUNT
    bcs stop_music          ; no such song
    cmp mus_song
    bne @start
    ldx mus_on
    bne @done               ; already playing
@start:
    ldx #0
    stx mus_on              ; the NMI keeps out while we set up
    sta mus_song
    tax
    lda song_lo,x
    sta ptr
    lda song_hi,x
    sta ptr+1
    ldy #0
    lda (ptr),y
    sta mus_loop
    iny
    ldx #0
@channel:
    lda (ptr),y
    sta mus_ctrl,x
    iny
    lda (ptr),y
    sta mus_ptr,x
    sta mus_start,x
    iny
    lda (ptr),y
    sta mus_ptr+1,x
    sta mus_start+1,x
    iny
    lda #1
    sta mus_timer,x         ; first notes on the next frame
    inx
    inx
    cpx #8
    bne @channel
    jsr silence_all
    lda #1
    sta mus_on
@done:
    rts

stop_music:
    lda #0
    sta mus_on
    lda #$FF
    sta mus_song
silence_all:
    lda #$30                ; constant volume 0
    sta $4000
    sta $4004
    sta $400C
    lda #$80                ; triangle: linear counter 0
    sta $4008
    sta $400B
    rts

music_update:
    lda mus_on
    beq @done
    ldx #0
@channel:
    dec mus_timer,x
    bne @next
    jsr mus_event
    lda mus_on
    beq @done               ; the song ended
@next:
    inx
    inx
    cpx #8
    bne @channel
@done:
    rts

; Read the next (note, frames) pair for channel X.
mus_event:
    lda (mus_ptr,x)
    cmp #$FF
    bne @event
    lda mus_loop            ; end of the stream
    beq @stop
    lda mus_start,x
    sta mus_ptr,x
    lda mus_start+1,x
    sta mus_ptr+1,x
    jmp mus_event
@stop:
    lda #0
    sta mus_on
    jmp silence_all
@event:
    sta mus_note
    jsr mus_advance
    lda (mus_ptr,x)
    sta mus_timer,x
    jsr mus_advance
    ldy mus_note
    cpy #$FE
    beq @hold
    jmp play_note
@hold:
    rts

mus_advance:
    inc mus_ptr,x
    bne @done
    inc mus_ptr+1,x
@done:
    rts

; Start note Y (0 = silence) on channel X.
play_note:
    cpx #2
    beq @pulse2
    bcs @not_pulse
    tya                     ; pulse 1
    beq @pulse1_off
    lda mus_ctrl,x
    sta $4000
    lda period_lo-1,y
    sta $4002
    lda period_hi-1,y
    sta $4003
    rts
@pulse1_off:
    lda #$30
    sta $4000
    rts
@pulse2:
    tya
    beq @pulse2_off
    lda mus_ctrl,x
    sta $4004
    lda period_lo-1,y
    sta $4006
    lda period_hi-1,y
    sta $4007
    rts
@pulse2_off:
    lda #$30
    sta $4004
    rts
@not_pulse:
    cpx #4
    bne @noise
    tya                     ; triangle
    beq @triangle_off
    lda #$FF                ; linear counter on, as long as possible
    sta $4008
    lda period_lo-1,y
    sta $400A
    lda period_hi-1,y
    sta $400B
    rts
@triangle_off:
    lda #$80
    sta $4008
    sta $400B
    rts
@noise:
    tya
    beq @noise_off
    and #$0F                ; note picks one of 16 pitches
    eor #$0F
    sta $400E
    lda mus_ctrl,x
    sta $400C
    lda #$08
    sta $400F
    rts
@noise_off:
    lda #$30
    sta $400C
    rts

; ---------------------------------------------------------------------------

nmi:
    pha
    txa
    pha
    tya
    pha
    lda #0
    sta OAMADDR
    lda #>oam
    sta OAMDMA
    ldx job_len
    beq @no_job
    bit PPUSTATUS
    lda job_addr+1
    sta PPUADDR
    lda job_addr
    sta PPUADDR
    ldy #0
@job:
    lda job_buf,y
    sta PPUDATA
    iny
    dex
    bne @job
    stx job_len             ; X = 0
@no_job:
    lda #0
    sta PPUSCROLL
    sta PPUSCROLL
    lda #CTRL_VALUE
    sta PPUCTRL
    jsr music_update
    inc nmi_count
    pla
    tay
    pla
    tax
    pla
    rti

irq:
    rti

.segment "RODATA"
palette_data:   .incbin "palette.bin"
solid_table:    .incbin "solid.bin"
face_offset:    .byte 0, 4, 8, 8    ; down, up, right, left (tiles into the sheet)
probe_dx:       .byte 8, 8, 18, <-3 ; point just in front of the player
probe_dy:       .byte 20, 3, 12, 12
bit_mask:       .byte $01, $02, $04, $08, $10, $20, $40, $80
op_table:       .word op_end, op_text, op_set, op_clear, op_if, op_jump, op_scene, op_wait
                .word op_music, op_setvar, op_addvar, op_subvar, op_ifvar, op_choice
                .word op_move, op_face, op_show
face_opposite:  .byte 1, 0, 3, 2        ; down<->up, right<->left
wander_dx:      .byte 0, 0, 16, <-16    ; down, up, right, left
wander_dy:      .byte 16, <-16, 0, 0
test_masks:     .byte 2, 5, 1, 6, 4, 3  ; = != < >= > <= as less/equal/greater bits
.if MAPPER = 2
bank_table:     .byte 0, 1, 2, 3, 4, 5, 6, 7
.endif

.include "songs.inc"
.include "scenes.inc"

.segment "CHARS"
chr_data:
    .incbin "chr.bin"

.segment "VECTORS"
    .word nmi, reset, irq
