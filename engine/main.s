; NES Studio engine runtime (NROM): top-down scenes, a 16x16 player,
; actors with text boxes, and exits between scenes.
;
; The build step (tools/build.py) writes the project's data into the
; generated-data folder, which ca65 searches for these:
;   chr.bin      8192 bytes: BG pattern table ($0000) + sprite table ($1000);
;                BG tiles $C0-$FF are the text-box font and border
;   palette.bin    32 bytes: 4 BG palettes + 4 sprite palettes
;   solid.bin     256 bytes: 1 for each BG tile the player can't walk into
;   font.inc      text-box tile numbers
;   scenes.inc    start position, player sheet, and per scene:
;                 sceneN_nt   1024 bytes: 960 tile numbers + 64 attribute bytes
;                 sceneN_spr  count, then OAM entries (y-1, tile, attr, x)
;                 sceneN_act  count, then x, y, tile, attr, text pointer (6 bytes)
;                 sceneN_exit count, then x0, y0, x1, y1 (tiles), to, toX, toY
;                 text        page count, then PAGE_LINES x LINE_CHARS tiles a page
;
; OAM: slots 0-3 player, then 4 per actor, then the scene's sprites.

.include "font.inc"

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
ACTOR_SIZE = 6          ; bytes per actor record
EXIT_SIZE = 7           ; bytes per exit record

; text box: rows 20-28, text on rows 22, 24, 26, columns 2-29
BOX_TOP    = 20
BOX_BOTTOM = 28
BOX_TEXT   = 22
BOX_SPRITE_Y = BOX_TOP * 8 - 8      ; OAM Y at which a sprite reaches the box
BOX_ATTR_ADDR = $23C0 + (BOX_TOP / 4) * 8
BOX_ATTR_LEN  = 24                  ; attribute rows 5-7 (pixel rows 160-255)

.segment "HEADER"
    .byte "NES", $1A
    .byte 2             ; 2 x 16 KB PRG-ROM
    .byte 1             ; 1 x 8 KB CHR-ROM
    .byte $01           ; mapper 0 (NROM), vertical mirroring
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
job_len:     .res 1     ; VRAM job for the next NMI: up to 32 bytes
job_addr:    .res 2

.segment "OAM"
oam: .res 256           ; shadow OAM, copied to the PPU every NMI

.segment "BSS"
job_buf: .res 32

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
    jsr draw_player
    jsr check_exits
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

    jsr load_scene_sprites
    jsr draw_player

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
    rts

; Fill OAM slots 4-63: actors (4 sprites each), then the scene's sprites.
load_scene_sprites:
    lda #$FF
    ldx #16
@hide:
    sta oam,x
    inx
    bne @hide

    ldx #16             ; X = OAM offset being filled
    ldy #0
    lda (actors),y
    sta count
    iny
@actor:
    lda count
    beq @sprites
    dec count
    lda (actors),y
    sta ax
    iny
    lda (actors),y
    sta ay
    iny
    lda (actors),y
    sta tmp
    iny
    lda (actors),y
    sta tmp2
    iny
    iny
    iny                 ; skip the text pointer
    jsr put_meta
    jmp @actor

@sprites:
    ldy #0
    lda (scene_spr),y
    beq @done
    asl a
    asl a
    sta count           ; bytes to copy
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

; Write a 16x16 sprite (tiles tmp, +1, +16, +17, attr tmp2) at (ax, ay)
; to OAM at offset X, and move X on by 16. Leaves Y alone.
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
    txa
    clc
    adc #16
    tax
    rts

; If the middle of the player's feet is in an exit, go through it.
check_exits:
    lda player_x
    clc
    adc #8
    lsr a
    lsr a
    lsr a
    sta pt_x            ; tile column
    lda player_y
    clc
    adc #12
    lsr a
    lsr a
    lsr a
    sta pt_y            ; tile row
    ldy #0
    lda (exits),y
    sta count
    iny
@loop:
    lda count
    beq @none
    dec count
    lda pt_x
    cmp (exits),y       ; column >= x0?
    bcc @skip0
    iny
    lda pt_y
    cmp (exits),y       ; row >= y0?
    bcc @skip1
    iny
    lda (exits),y
    cmp pt_x            ; x1 >= column?
    bcc @skip2
    iny
    lda (exits),y
    cmp pt_y            ; y1 >= row?
    bcc @skip3
    iny
    lda (exits),y       ; destination scene
    pha
    iny
    lda (exits),y
    sta player_x
    iny
    lda (exits),y
    sta player_y
    pla
    jmp load_scene
@skip0:
    iny
@skip1:
    iny
@skip2:
    iny
@skip3:
    iny
    iny
    iny
    iny
    jmp @loop
@none:
    rts

; ---------------------------------------------------------------------------
; Player

move_player:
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

; Carry set if the feet box (feet_l..feet_r, feet_t..feet_b) overlaps an actor.
actor_overlap:
    ldy #0
    lda (actors),y
    sta count
    iny
@loop:
    lda count
    beq @none
    dec count
    lda (actors),y
    sta ax
    iny
    lda (actors),y
    sta ay
    tya
    clc
    adc #(ACTOR_SIZE - 1)
    tay                     ; Y = next record
    lda ax
    cmp feet_r
    beq @x_ok
    bcs @loop               ; actor starts right of the feet
@x_ok:
    clc
    adc #15
    cmp feet_l
    bcc @loop               ; actor ends left of the feet
    lda ay
    clc
    adc #ACTOR_TOP
    cmp feet_b
    beq @y_ok
    bcs @loop               ; actor body starts below the feet
@y_ok:
    lda ay
    clc
    adc #15
    cmp feet_t
    bcc @loop               ; actor ends above the feet
    sec
    rts
@none:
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

; A was pressed: if an actor is just in front of the player, show its text.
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
    ldy #0
    lda (actors),y
    sta count
    iny
@loop:
    lda count
    beq @none
    dec count
    lda pt_x
    sec
    sbc (actors),y          ; pt_x - actor x
    cmp #16
    bcs @next               ; outside 0-15 (a borrow wraps to 128+)
    iny
    lda pt_y
    sec
    sbc (actors),y
    dey
    cmp #16
    bcs @next
    iny                     ; hit: text pointer is at +4
    iny
    iny
    iny
    lda (actors),y
    sta text_ptr
    iny
    lda (actors),y
    sta text_ptr+1
    jmp show_text
@next:
    tya
    clc
    adc #ACTOR_SIZE
    tay
    jmp @loop
@none:
    rts

; Open a text box, show each page of text_ptr until A is pressed, then
; put the scene back. Runs its own frame loop.
show_text:
    inc in_text
    jsr hide_box_sprites

    lda #BOX_TL             ; frame
    ldx #BOX_T
    ldy #BOX_TR
    jsr make_row
    lda #BOX_TOP
    jsr queue_row
    lda #BOX_TOP + 1
    sta tmp2
@sides:
    lda #BOX_L
    ldx #TILE_SPACE
    ldy #BOX_R
    jsr make_row
    lda tmp2
    jsr queue_row
    inc tmp2
    lda tmp2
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
    jsr queue_job

    ldy #0
    lda (text_ptr),y
    sta pages
    jsr next_text_byte
@page:
    lda #BOX_TEXT
    sta tmp2
@line:
    lda #BOX_L
    ldx #TILE_SPACE
    ldy #BOX_R
    jsr make_row
    ldx #2
@char:
    ldy #0
    lda (text_ptr),y
    sta job_buf,x
    jsr next_text_byte
    inx
    cpx #2 + LINE_CHARS
    bne @char
    lda tmp2
    jsr queue_row
    inc tmp2
    inc tmp2
    lda tmp2
    cmp #BOX_TEXT + PAGE_LINES * 2
    bne @line
@wait_a:
    jsr wait_frame
    jsr read_joypad
    lda pressed
    and #BTN_A
    beq @wait_a
    dec pages
    bne @page

    lda #BOX_TOP            ; put the scene's rows back
    sta tmp2
@restore:
    lda tmp2
    jsr copy_scene_row
    lda tmp2
    jsr queue_row
    inc tmp2
    lda tmp2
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

.include "scenes.inc"

.segment "CHARS"
    .incbin "chr.bin"

.segment "VECTORS"
    .word nmi, reset, irq
