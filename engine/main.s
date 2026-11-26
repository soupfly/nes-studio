; NES Studio engine runtime: top-down scenes up to 4 screens wide and 4 tall
; (8 screens at most) with a camera that scrolls smoothly in both
; directions, a 16x16 player, actors and triggers running scripts, text boxes,
; exits between scenes, and music.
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
;   scenes.inc    start position, player sheet, size tables, and per scene:
;                 sceneN_map  width x height tile numbers, row by row
;                 sceneN_area (width/2) x (height/2) palette numbers, one per
;                             16x16 area, row by row
;                 sceneN_spr  count, then x, y (2 bytes each), tile, attr,
;                             animation clock
;                 sceneN_act  count, then x, y (2 bytes each), tile, attr,
;                             flags, facing, animation clock, script pointer
;                             (11 bytes each)
;   anims.inc     animation clocks and animated background tiles (anim.s)
;                 sceneN_exit count, then x0, y0, x1, y1 (tiles), to,
;                             arrival x, y (2 bytes each)
;                 sceneN_trig count, then x0, y0, x1, y1 (tiles), script pointer
;                 sceneN_start the scene's start script
;                 scripts     bytecode, see script.s
;                 text        page count, then PAGE_LINES x LINE_CHARS bytes a page;
;                             a byte below $20 prints that variable's value
;
; Positions are world pixels, 16-bit (scenes are up to 1024 pixels wide and
; 960 tall). The camera is the world position of the screen's top-left.
; Nametables use vertical mirroring: the two side by side hold a 64x30 tile
; window of the map that wraps both ways, and the camera's edges are drawn
; in a column or row at a time as it moves (scroll.s).
;
; OAM: slots 0-3 player, then 4 per actor, then the scene's sprites.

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
; The nametable bits are added from the camera.
CTRL_VALUE = %10001000
CTRL_INC32 = %00000100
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
ACTOR_SIZE = 11         ; bytes per actor record
MAX_ACTORS = 8
; act_flags bits (the first three come from the ROM record)
AF_SHEET    = %00000001 ; has a walk sheet like the player's
AF_WANDER   = %00000010 ; wanders near its starting place
AF_HIDDEN   = %00000100 ; not drawn, not solid, can't be talked to
AF_WALKING  = %00001000 ; heading for act_tx/act_ty
AF_SCRIPTED = %00010000 ; a script is moving it: walls don't stop it
WANDER_RANGE = 32       ; wanderers stay this close to where they started
PLAYER_ID = $FF         ; actor number scripts use for the player
EXIT_SIZE = 9           ; bytes per exit record
TRIG_SIZE = 6           ; bytes per trigger record
DECOR_SIZE = 7          ; bytes per scene sprite
NO_CLOCK = $FF          ; not animated

; script opcodes (tools/script.py writes these)
OP_END   = 0            ; stop
OP_TEXT  = 1            ; text pointer (2): show a text box
OP_SET   = 2            ; flag: set it
OP_CLEAR = 3            ; flag: clear it
OP_IF    = 4            ; flag, else pointer (2): go on if set, else jump
OP_JUMP  = 5            ; pointer (2)
OP_SCENE = 6            ; scene, x (2), y (2): go to a scene
OP_WAIT  = 7            ; frames: pause
OP_MUSIC = 8            ; song ($FF = stop): play a song
OP_SETVAR = 9           ; variable, value
OP_ADDVAR = 10          ; variable, amount (stops at 255)
OP_SUBVAR = 11          ; variable, amount (stops at 0)
OP_IFVAR = 12           ; variable, test, value, else pointer (2)
OP_CHOICE = 13          ; count, prompt line, count x option lines, count x pointers
OP_MOVE  = 14           ; actor ($FF = player), x (2), y (2): walk there
OP_FACE  = 15           ; actor, direction
OP_SHOW  = 16           ; actor, 0 = hide / 1 = show
OP_SOUND = 17           ; sound: play a sound effect
OP_COUNT = 18

VAR_MARK_END = $20      ; text bytes below this print a variable

; scene_music values
MUSIC_KEEP = $FE        ; leave whatever is playing
MUSIC_STOP = $FF

; The text box is a banner across the bottom of the screen, 10 rows tall,
; starting on screen row 18 or 19 so that it lines up with the 16x16
; colour areas (see open_box). Rows within it:
BOX_ROWS   = 10
BOX_LINE0  = 2          ; text lines at rows 2, 4, 6
BOX_ANSWER = 4          ; a choice's answers at rows 4-7
TEXT_COL   = 2          ; text starts at this screen column
CHOICE_COL = 5          ; answers start here; the cursor sits 2 to the left
BOX_COLS   = 34         ; tiles across, from an even column left of the screen

VBUF_SIZE = 192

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
; keep $00-$10 in this order: the tests read them
nmi_count:   .res 1     ; $00
buttons:     .res 1     ; $01
player_x:    .res 1     ; $02 low byte of the player's world x
player_y:    .res 1     ; $03 low byte of the player's world y
facing:      .res 1     ; $04
cur_scene:   .res 1     ; $05
in_text:     .res 1     ; $06 nonzero while a text box is open
cur_trigger: .res 1     ; $07 trigger the player stands in (1-based, 0 = none)
mus_song:    .res 1     ; $08 song playing ($FF = none)
mus_on:      .res 1     ; $09 nonzero while the music player runs
player_xh:   .res 1     ; $0A high bytes of the player's position
player_yh:   .res 1     ; $0B
cam_x:       .res 2     ; $0C camera (world position of the screen's top left)
cam_y:       .res 2     ; $0E
box_top:     .res 1     ; $10 screen row of the text box's top
; music player state, one entry per channel at 0, 2, 4, 6
; (pulse 1, pulse 2, triangle, noise); used only by the NMI once mus_on is set
mus_ptr:     .res 8
mus_start:   .res 8
mus_timer:   .res 8
mus_ctrl:    .res 8
mus_loop:    .res 1
mus_note:    .res 1
mus_cur:     .res 8     ; each channel's current music note
sfx_chan:    .res 1     ; sound effect playing: 0 none, 1 pulse 2, 2 noise
sfx_timer:   .res 1
sfx_ptr:     .res 2
sfx_hi:      .res 1     ; pulse timer high byte last written
sfx_new:     .res 1
pressed:     .res 1     ; buttons that went down this frame
moving:      .res 1
anim:        .res 1
ptr:         .res 2
ptr2:        .res 2
tmp:         .res 1
tmp2:        .res 1
tmp3:        .res 2
count:       .res 1
test_x:      .res 2     ; candidate position for collision tests
test_y:      .res 2
pt_x:        .res 2     ; point being tested
pt_y:        .res 2
feet_l:      .res 2     ; the feet box being tested
feet_r:      .res 2
feet_t:      .res 2
feet_b:      .res 2
ax:          .res 2     ; a body being tested or drawn
ay:          .res 2
spr_y:       .res 2     ; screen position of a sprite being drawn
spr_x:       .res 2
oam_top:     .res 1     ; put_meta: OAM Y of its rows ($FF = off screen)
oam_bot:     .res 1
x_left:      .res 1     ; put_meta: nonzero if its columns are on screen
x_right:     .res 1
; the scene
scene_spr:   .res 2
actors:      .res 2
exits:       .res 2
triggers:    .res 2
map_base:    .res 2     ; tile numbers, row by row
area_base:   .res 2     ; palette per 16x16 area
map_w:       .res 1     ; width in tiles: 32, 64, 96 or 128
map_h:       .res 1     ; height in tiles: 30, 60, 90 or 120
map_k:       .res 1     ; width in screens
lim_x:       .res 2     ; furthest the player's x and y can go
lim_y:       .res 2
cam_max_x:   .res 2
cam_max_y:   .res 2
; scrolling
cam_col:     .res 1     ; camera position in tiles
cam_row:     .res 1
want_col:    .res 1     ; map column / row still to draw ($FF = none)
want_row:    .res 1
scroll_x:    .res 1     ; what the NMI writes to the PPU
scroll_y:    .res 1
scroll_nt:   .res 1
er_row:      .res 1     ; emit_row / emit_col arguments
er_col:      .res 1
er_len:      .res 1
nt_row:      .res 1
q_col:       .res 1     ; a 16x16 area
q_row:       .res 1
pend_attr:   .res 1     ; attribute byte waiting to be queued ($FF = none)
; VRAM update list, filled by the main code and sent by the NMI
vbuf_len:    .res 1
vbuf_ready:  .res 1
ctrl_base:   .res 1     ; PPUCTRL while sending the list (NMI bit off during loads)
; text
text_ptr:    .res 2
pages:       .res 1
text_row:    .res 1     ; text box: row being drawn
line_row:    .res 1
line_col:    .res 1     ; first screen column of a line
line_len:    .res 1     ; source bytes in a line
line_left:   .res 1
num:         .res 1     ; number being printed
num_place:   .res 1
num_started: .res 1
choice_n:    .res 1     ; answers in a choice
choice_i:    .res 1     ; answer the cursor is on
box_col:     .res 1     ; map column where the text box starts
; actors
actor_n:     .res 1     ; actors in this scene
act_i:       .res 1     ; loop counter for draw_actors
ignore_actor:.res 1     ; actor being moved ($FF = the player)
act_move:    .res 1     ; actor a script is moving
move_tx:     .res 2     ; where a script is walking the player
move_ty:     .res 2
rng:         .res 1     ; random number state
oam_save:    .res 1
; scripts
script_ptr:  .res 2
vec:         .res 2     ; jump vector for script opcodes

.segment "OAM"
oam: .res 256           ; shadow OAM, copied to the PPU every NMI

.segment "BSS"
vbuf:      .res VBUF_SIZE   ; segments: addr hi, addr lo, count ($80 = +32), data; 0 ends
line_buf:  .res 40
row_buf:   .res 40
attr_sh:   .res 128         ; copy of both attribute tables
flags:     .res 8           ; 64 flags, cleared at power-on
vars:      .res 32          ; 32 variables, cleared at power-on
act_x:     .res MAX_ACTORS  ; world position, low and high bytes
act_xh:    .res MAX_ACTORS
act_y:     .res MAX_ACTORS
act_yh:    .res MAX_ACTORS
act_tx:    .res MAX_ACTORS  ; where it's walking to
act_txh:   .res MAX_ACTORS
act_ty:    .res MAX_ACTORS
act_tyh:   .res MAX_ACTORS
act_hx:    .res MAX_ACTORS  ; home: where it started in this scene
act_hxh:   .res MAX_ACTORS
act_hy:    .res MAX_ACTORS
act_hyh:   .res MAX_ACTORS
act_tile:  .res MAX_ACTORS
act_attr:  .res MAX_ACTORS
act_flags: .res MAX_ACTORS
act_face:  .res MAX_ACTORS
act_anim:  .res MAX_ACTORS
act_timer: .res MAX_ACTORS  ; frames until a wanderer's next step
act_clock: .res MAX_ACTORS  ; animation clock ($FF = none)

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
    jsr init_clocks
.if MAPPER = 2
    jsr load_chr_ram
.endif
    jsr load_palette
    lda #<START_X
    sta player_x
    lda #>START_X
    sta player_xh
    lda #<START_Y
    sta player_y
    lda #>START_Y
    sta player_yh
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
    jsr refresh
    jsr check_exits
    bcs @moved_scene        ; a new scene starts outside every trigger
    jsr check_triggers
@moved_scene:
    jmp main_loop

; Once a frame: follow the player with the camera, queue any map edge that
; came into view, and redraw the sprites.
refresh:
    jsr update_camera
    jsr draw_player
    jsr draw_actors
    jmp draw_decor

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

; A = next random number (8-bit LFSR).
random:
    lda rng
    asl a
    bcc @done
    eor #$1D
@done:
    sta rng
    rts

; ---------------------------------------------------------------------------
; VRAM update list. The main code adds segments between frames and marks the
; list ready; the NMI sends it during vblank (or load_scene sends it straight
; away while the screen is off).

; Start a segment: A = address high, X = address low, Y = count (+$80 to
; step down a column). Leaves X = where its data goes in vbuf.
vb_begin:
    stx tmp2
    ldx vbuf_len
    sta vbuf,x
    lda tmp2
    sta vbuf+1,x
    tya
    sta vbuf+2,x
    inx
    inx
    inx
    stx vbuf_len
    rts

; Add byte A to the current segment. Keeps Y.
vb_byte:
    ldx vbuf_len
    sta vbuf,x
    inc vbuf_len
    rts

; Close the list and let the next NMI send it.
vb_commit:
    ldx vbuf_len
    lda #0
    sta vbuf,x
    lda #1
    sta vbuf_ready
    rts

; Send the list to the PPU and empty it.
vb_flush:
    ldx #0
@segment:
    lda vbuf,x
    beq @done
    bit PPUSTATUS
    sta PPUADDR
    lda vbuf+1,x
    sta PPUADDR
    lda vbuf+2,x
    asl a                   ; carry = step down a column
    lda ctrl_base
    bcc @across
    ora #CTRL_INC32
@across:
    sta PPUCTRL
    lda vbuf+2,x
    and #$7F
    tay
    inx
    inx
    inx
@byte:
    lda vbuf,x
    sta PPUDATA
    inx
    dey
    bne @byte
    jmp @segment
@done:
    lda #0
    sta vbuf_len
    sta vbuf
    sta vbuf_ready
    rts

; Commit the list and wait for the NMI to send it.
vb_wait:
    jsr vb_commit
    jmp wait_frame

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

; A = scene number, with the player already placed in it. Blanks the screen,
; draws the scene around the player, turns the screen on, starts its music
; and runs its start script.
load_scene:
    sta cur_scene
    lda #0
    sta PPUCTRL         ; NMI off while we own the PPU
    sta PPUMASK         ; rendering off
    sta ctrl_base       ; and keep the NMI off while sending updates
    sta vbuf_len
    sta vbuf_ready
    sta vbuf
    ldx cur_scene
    lda scene_bank,x    ; the scene's data, scripts and text live here
    jsr set_bank
    ldx cur_scene
    lda scene_map_lo,x
    sta map_base
    lda scene_map_hi,x
    sta map_base+1
    lda scene_area_lo,x
    sta area_base
    lda scene_area_hi,x
    sta area_base+1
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
    lda scene_w,x
    sta map_w
    lda scene_h,x
    sta map_h
    jsr set_limits

    jsr init_actors
    jsr camera_on_player
    jsr draw_whole_view
    lda #$FF
    ldx #16
@hide:                      ; clear the actor and scene sprite slots
    sta oam,x
    inx
    bne @hide
    jsr draw_player
    jsr draw_actors
    jsr draw_decor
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
    lda #CTRL_VALUE
    sta ctrl_base
    jsr set_scroll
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

; Map size -> how far the player and camera can go.
set_limits:
    lda map_w               ; width in screens = width / 32
    lsr a
    lsr a
    lsr a
    lsr a
    lsr a
    sta map_k
    ; lim_x = width * 8 - 16, cam_max_x = width * 8 - 256
    lda #0
    sta lim_x+1
    lda map_w
    asl a
    rol lim_x+1
    asl a
    rol lim_x+1
    asl a
    rol lim_x+1
    sta lim_x               ; width * 8
    sec
    sbc #0
    sta cam_max_x
    lda lim_x+1
    sbc #1
    sta cam_max_x+1         ; - 256
    lda lim_x
    sec
    sbc #16
    sta lim_x
    lda lim_x+1
    sbc #0
    sta lim_x+1
    ; lim_y = height * 8 - 17, cam_max_y = height * 8 - 240
    lda #0
    sta lim_y+1
    lda map_h
    asl a
    rol lim_y+1
    asl a
    rol lim_y+1
    asl a
    rol lim_y+1
    sta lim_y
    sec
    sbc #240
    sta cam_max_y
    lda lim_y+1
    sbc #0
    sta cam_max_y+1
    lda lim_y
    sec
    sbc #17
    sta lim_y
    lda lim_y+1
    sbc #0
    sta lim_y+1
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
    lda vbuf_ready
    beq @no_updates
    jsr vb_flush
@no_updates:
    jsr anim_update
    jsr set_scroll
    jsr music_update
    jsr sfx_update
    inc nmi_count
    pla
    tay
    pla
    tax
    pla
    rti

; Point the PPU at the camera: nametable, then x and y scroll.
set_scroll:
    lda scroll_nt
    ora #CTRL_VALUE
    sta PPUCTRL
    bit PPUSTATUS
    lda scroll_x
    sta PPUSCROLL
    lda scroll_y
    sta PPUSCROLL
    rts

irq:
    rti

.include "scroll.s"
.include "player.s"
.include "actors.s"
.include "text.s"
.include "script.s"
.include "music.s"
.include "anim.s"

.segment "RODATA"
palette_data:   .incbin "palette.bin"
solid_table:    .incbin "solid.bin"
face_offset:    .byte 0, 4, 8, 8    ; down, up, right, left (tiles into the sheet)
probe_dx:       .byte 8, 8, 18, <-3 ; point just in front of the player
probe_dxh:      .byte 0, 0, 0, $FF
probe_dy:       .byte 20, 3, 12, 12
bit_mask:       .byte $01, $02, $04, $08, $10, $20, $40, $80
op_table:       .word op_end, op_text, op_set, op_clear, op_if, op_jump, op_scene, op_wait
                .word op_music, op_setvar, op_addvar, op_subvar, op_ifvar, op_choice
                .word op_move, op_face, op_show, op_sound
test_masks:     .byte 2, 5, 1, 6, 4, 3  ; = != < >= > <= as less/equal/greater bits
face_opposite:  .byte 1, 0, 3, 2        ; down<->up, right<->left
wander_dx:      .byte 0, 0, 16, <-16    ; down, up, right, left
wander_dxh:     .byte 0, 0, 0, $FF
wander_dy:      .byte 16, <-16, 0, 0
wander_dyh:     .byte 0, $FF, 0, 0
quad_shift:     .byte 0, 2, 4, 6        ; attribute bits for each corner
quad_mask:      .byte %11111100, %11110011, %11001111, %00111111
.if MAPPER = 2
bank_table:     .byte 0, 1, 2, 3, 4, 5, 6, 7
.endif

.include "songs.inc"
.include "anims.inc"
.include "scenes.inc"

.segment "CHARS"
chr_data:
    .incbin "chr.bin"

.segment "VECTORS"
    .word nmi, reset, irq
