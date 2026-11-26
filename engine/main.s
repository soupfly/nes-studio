; NES Studio engine runtime (NROM, single scene, top-down player).
;
; The build step (tools/build.py) turns project.json into these binaries,
; which are pulled in with .incbin from the generated-data folder:
;   chr.bin        8192 bytes: BG pattern table ($0000) + sprite table ($1000)
;   palette.bin      32 bytes: 4 BG palettes + 4 sprite palettes
;   nametable.bin  1024 bytes: 960 tile indices + 64 attribute bytes
;   sprites.bin    1 + 4*n bytes: count, then OAM entries (y, tile, attr, x)
;   player.bin        4 bytes: x, y, first tile of the player sheet, attr
;   solid.bin       256 bytes: 1 for each BG tile the player can't walk into
;
; The player is 16x16 (4 sprites, OAM slots 0-3). Its sheet holds 2 walk
; frames for each of down, up and side, 2 tiles apart starting at the sheet's
; first tile (bottom halves 16 tiles further on). Left is side, mirrored.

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

.segment "HEADER"
    .byte "NES", $1A
    .byte 2             ; 2 x 16 KB PRG-ROM
    .byte 1             ; 1 x 8 KB CHR-ROM
    .byte $01           ; mapper 0 (NROM), vertical mirroring
    .byte $00
    .res 8, $00

.segment "ZEROPAGE"
; keep the first five in this order: tests/boot_test.lua reads them
nmi_count:   .res 1     ; $00
buttons:     .res 1     ; $01
player_x:    .res 1     ; $02
player_y:    .res 1     ; $03
facing:      .res 1     ; $04
moving:      .res 1
anim:        .res 1
player_tile: .res 1
player_attr: .res 1
ptr:         .res 2
tmp:         .res 1
test_px:     .res 1     ; candidate player position for collision tests
test_py:     .res 1
pt_x:        .res 1     ; pixel being tested by point_solid
pt_y:        .res 1

.segment "OAM"
oam: .res 256           ; shadow OAM, copied to the PPU every NMI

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

    lda #$FF            ; Y = $FF puts every sprite off screen
@hide_sprites:
    sta oam,x
    inx
    bne @hide_sprites

@vblank2:               ; second wait: PPU is ready
    bit PPUSTATUS
    bpl @vblank2

    jsr load_palette
    jsr load_nametable
    jsr load_sprites

    ; player starts where the editor placed it
    lda player_data+0
    sta player_x
    lda player_data+1
    sta player_y
    lda player_data+2
    sta player_tile
    lda player_data+3
    sta player_attr
    jsr draw_player

    lda #0
    sta PPUSCROLL
    sta PPUSCROLL
    lda #CTRL_VALUE
    sta PPUCTRL
    lda #MASK_VALUE
    sta PPUMASK

main_loop:
    lda nmi_count
@wait_frame:
    cmp nmi_count
    beq @wait_frame
    jsr read_joypad
    jsr move_player
    jsr draw_player
    jmp main_loop

; ---------------------------------------------------------------------------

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

load_nametable:         ; 1024 bytes to $2000 (tiles + attributes)
    bit PPUSTATUS
    lda #$20
    sta PPUADDR
    lda #$00
    sta PPUADDR
    lda #<nametable_data
    sta ptr
    lda #>nametable_data
    sta ptr+1
    ldx #4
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

load_sprites:           ; scene sprites go in OAM slots 4..63 (0-3 = player)
    lda sprite_count
    beq @done
    asl a
    asl a
    sta tmp             ; bytes to copy
    ldx #0
@loop:
    lda sprite_data,x
    sta oam+16,x
    inx
    cpx tmp
    bne @loop
@done:
    rts

read_joypad:            ; buttons = A B Select Start Up Down Left Right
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
    rts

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
    jsr box_solid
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
    jsr box_solid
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

; Carry set if the hitbox of a player at (test_px, test_py) touches a solid tile.
box_solid:
    lda test_px
    clc
    adc #HIT_L
    sta pt_x
    lda test_py
    clc
    adc #HIT_T
    sta pt_y
    jsr point_solid         ; top-left
    bcs @hit
    lda test_px
    clc
    adc #HIT_R
    sta pt_x
    jsr point_solid         ; top-right
    bcs @hit
    lda test_py
    clc
    adc #HIT_B
    sta pt_y
    jsr point_solid         ; bottom-right
    bcs @hit
    lda test_px
    clc
    adc #HIT_L
    sta pt_x
    jsr point_solid         ; bottom-left
@hit:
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
    adc #<nametable_data
    sta ptr
    lda ptr+1
    adc #>nametable_data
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
    adc player_tile
    sta tmp
    lda anim                ; walk frame: switch every 8 frames
    and #$08
    lsr a
    lsr a                   ; 0 or 2 tiles on
    clc
    adc tmp
    sta tmp

    lda player_attr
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

nmi:
    pha
    lda #0
    sta OAMADDR
    lda #>oam
    sta OAMDMA
    lda #0
    sta PPUSCROLL
    sta PPUSCROLL
    lda #CTRL_VALUE
    sta PPUCTRL
    inc nmi_count
    pla
    rti

irq:
    rti

.segment "RODATA"
palette_data:   .incbin "palette.bin"
nametable_data: .incbin "nametable.bin"
sprite_count:   .incbin "sprites.bin"
sprite_data     = sprite_count + 1
player_data:    .incbin "player.bin"
solid_table:    .incbin "solid.bin"
face_offset:    .byte 0, 4, 8, 8    ; down, up, right, left (tiles into the sheet)

.segment "CHARS"
    .incbin "chr.bin"

.segment "VECTORS"
    .word nmi, reset, irq
