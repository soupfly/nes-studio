; Animation clocks and animated background tiles (anims.inc, see tools/build.py).
;
; Each clock counts its own speed and steps its frame number 0..frames-1.
; Actors and placed sprites add their clock's frame to their tile when drawn.
; On UxROM, an animated background tile's picture in CHR-RAM is rewritten
; with the next frame's 16 bytes when its clock steps, so every copy of it on
; the map changes at once. This runs in the NMI, so tiles keep animating
; while a text box is open; at most two tile pictures are written a frame.

.segment "ZEROPAGE"
nmi_ptr:  .res 2        ; NMI-only temporaries
nmi_y:    .res 1
nmi_left: .res 1

.segment "BSS"
clk_timer:  .res 16
clk_frame:  .res 16
tile_pend:  .res 4      ; an animated tile waiting to be redrawn

.segment "CODE"

; Start every clock at its full speed (reset).
init_clocks:
    ldx #0
@loop:
    cpx #CLOCK_COUNT
    beq @done
    lda clk_speed,x
    sta clk_timer,x
    inx
    bne @loop
@done:
    rts

; In the NMI, after the VRAM list: step the clocks, then redraw tiles.
anim_update:
    ldx #0
@clock:
    cpx #CLOCK_COUNT
    beq @tiles
    dec clk_timer,x
    bne @next
    lda clk_speed,x
    sta clk_timer,x
    inc clk_frame,x
    lda clk_frame,x
    cmp clk_frames,x
    bcc @stepped
    lda #0
    sta clk_frame,x
@stepped:
.if MAPPER = 2
    ldy #0                  ; mark the tiles that use this clock
@mark:
    cpy #TILE_ANIM_COUNT
    beq @next
    txa
    cmp tile_anim_clock,y
    bne @not_this
    lda #1
    sta tile_pend,y
@not_this:
    iny
    jmp @mark
.endif
@next:
    inx
    jmp @clock
@tiles:
.if MAPPER = 2
    lda #2
    sta nmi_left
    ldy #0
@tile:
    cpy #TILE_ANIM_COUNT
    beq @done
    lda tile_pend,y
    beq @tile_next
    lda #0
    sta tile_pend,y
    ldx tile_anim_clock,y   ; the frame's 16 bytes: data + frame * 16
    lda clk_frame,x
    asl a
    asl a
    asl a
    asl a
    clc
    adc tile_anim_data_lo,y
    sta nmi_ptr
    lda tile_anim_data_hi,y
    adc #0
    sta nmi_ptr+1
    lda #CTRL_VALUE         ; step across
    sta PPUCTRL
    bit PPUSTATUS
    lda tile_anim_hi,y
    sta PPUADDR
    lda tile_anim_lo,y
    sta PPUADDR
    sty nmi_y
    ldy #0
@byte:
    lda (nmi_ptr),y
    sta PPUDATA
    iny
    cpy #16
    bne @byte
    ldy nmi_y
    dec nmi_left
    beq @done
@tile_next:
    iny
    jmp @tile
.endif
@done:
    rts
