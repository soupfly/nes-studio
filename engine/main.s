; NES Studio engine runtime (NROM, single scene, top-down player).
;
; The build step (tools/build.py) turns project.json into these binaries,
; which are pulled in with .incbin from the generated-data folder:
;   chr.bin        8192 bytes: BG pattern table ($0000) + sprite table ($1000)
;   palette.bin      32 bytes: 4 BG palettes + 4 sprite palettes
;   nametable.bin  1024 bytes: 960 tile indices + 64 attribute bytes
;   sprites.bin    1 + 4*n bytes: count, then OAM entries (y, tile, attr, x)
;   player.bin        4 bytes: x, y, tile, attr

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

.segment "HEADER"
    .byte "NES", $1A
    .byte 2             ; 2 x 16 KB PRG-ROM
    .byte 1             ; 1 x 8 KB CHR-ROM
    .byte $01           ; mapper 0 (NROM), vertical mirroring
    .byte $00
    .res 8, $00

.segment "ZEROPAGE"
nmi_count: .res 1
buttons:   .res 1
ptr:       .res 2
tmp:       .res 1
player_x:  .res 1
player_y:  .res 1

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
    sta oam+1
    lda player_data+3
    sta oam+2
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

load_sprites:           ; scene sprites go in OAM slots 1..63 (slot 0 = player)
    lda sprite_count
    beq @done
    asl a
    asl a
    sta tmp             ; bytes to copy
    ldx #0
@loop:
    lda sprite_data,x
    sta oam+4,x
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
    lda buttons
    and #BTN_RIGHT
    beq @not_right
    lda player_x
    cmp #248
    bcs @not_right
    inc player_x
@not_right:
    lda buttons
    and #BTN_LEFT
    beq @not_left
    lda player_x
    beq @not_left
    dec player_x
@not_left:
    lda buttons
    and #BTN_DOWN
    beq @not_down
    lda player_y
    cmp #224
    bcs @not_down
    inc player_y
@not_down:
    lda buttons
    and #BTN_UP
    beq @not_up
    lda player_y
    cmp #8
    bcc @not_up
    dec player_y
@not_up:
    rts

draw_player:
    ldx player_y
    dex                 ; sprites appear one line below their OAM Y
    stx oam+0
    lda player_x
    sta oam+3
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

.segment "CHARS"
    .incbin "chr.bin"

.segment "VECTORS"
    .word nmi, reset, irq
