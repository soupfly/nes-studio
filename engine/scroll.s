; Camera and map drawing.
;
; The nametables (two side by side, vertical mirroring) hold a 64 x 30 tile
; window of the map that wraps both ways: map column c goes in nametable
; column c mod 64 and map row r in nametable row r mod 30. The camera shows
; 33 columns x 30 rows of it (one more column when it isn't on a tile
; boundary). When the camera crosses a tile boundary the new column or row
; is drawn in during the next vblank, at most one per frame.
;
; Colour areas (16x16) are drawn the same way. attr_sh keeps a copy of both
; attribute tables so one area can change without disturbing its neighbours.

.segment "ZEROPAGE"
er_run:   .res 1        ; tiles in the current nametable segment
er_src:   .res 1        ; index into the source data
mul:      .res 2
old_col:  .res 1
old_row:  .res 1

.segment "CODE"

; ---------------------------------------------------------------------------
; Camera

; Put the camera on the player at once (scene load): no edges to draw.
camera_on_player:
    jsr place_camera
    lda #$FF
    sta want_col
    sta want_row
    sta pend_attr
    rts

; Follow the player and queue the map edge that came into view. Call once a
; frame; commits the VRAM list.
update_camera:
    lda cam_col
    sta old_col
    lda cam_row
    sta old_row
    jsr place_camera
    lda cam_col
    cmp old_col
    beq @rows
    bcc @left
    clc                     ; moved right: the column 32 tiles on
    adc #32
    cmp map_w
    bcs @rows
    sta want_col
    jmp @rows
@left:
    sta want_col            ; moved left: the column at the left edge
@rows:
    lda cam_row
    cmp old_row
    beq @draw
    bcc @up
    clc                     ; moved down: the row 29 tiles on
    adc #29
    sta want_row
    jmp @draw
@up:
    sta want_row            ; moved up: the row at the top
@draw:                      ; one edge a frame keeps vblank short
    lda want_col
    cmp #$FF
    beq @no_col
    sta er_col
    jsr stream_col
    lda #$FF
    sta want_col
    jmp vb_commit
@no_col:
    lda want_row
    cmp #$FF
    beq @done
    sta er_row
    jsr stream_row_view
    lda #$FF
    sta want_row
@done:
    jmp vb_commit

; Camera = player - (120, 112), kept inside the map; then its tile position
; and the scroll values the NMI writes.
place_camera:
    lda player_x
    sec
    sbc #120
    sta cam_x
    lda player_xh
    sbc #0
    sta cam_x+1
    bcs @x_not_negative
    lda #0
    sta cam_x
    sta cam_x+1
    beq @x_done
@x_not_negative:
    lda cam_max_x           ; past the right edge?
    cmp cam_x
    lda cam_max_x+1
    sbc cam_x+1
    bcs @x_done
    lda cam_max_x
    sta cam_x
    lda cam_max_x+1
    sta cam_x+1
@x_done:
    lda player_y
    sec
    sbc #112
    sta cam_y
    lda player_yh
    sbc #0
    sta cam_y+1
    bcs @y_not_negative
    lda #0
    sta cam_y
    sta cam_y+1
    beq @y_done
@y_not_negative:
    lda cam_max_y
    cmp cam_y
    lda cam_max_y+1
    sbc cam_y+1
    bcs @y_done
    lda cam_max_y
    sta cam_y
    lda cam_max_y+1
    sta cam_y+1
@y_done:
    lda cam_x+1             ; tile column = cam_x / 8
    asl a
    asl a
    asl a
    asl a
    asl a
    sta tmp
    lda cam_x
    lsr a
    lsr a
    lsr a
    ora tmp
    sta cam_col
    lda cam_y+1             ; tile row = cam_y / 8
    asl a
    asl a
    asl a
    asl a
    asl a
    sta tmp
    lda cam_y
    lsr a
    lsr a
    lsr a
    ora tmp
    sta cam_row
    lda cam_x               ; scroll x, and which nametable is on the left
    sta scroll_x
    lda cam_x+1
    and #1
    sta scroll_nt
    lda cam_y               ; scroll y = cam_y mod 240
    sta tmp3
    lda cam_y+1
    sta tmp3+1
@mod240:
    lda tmp3
    cmp #240
    lda tmp3+1
    sbc #0
    bcc @scroll_y
    lda tmp3
    sec
    sbc #240
    sta tmp3
    lda tmp3+1
    sbc #0
    sta tmp3+1
    jmp @mod240
@scroll_y:
    lda tmp3
    sta scroll_y
    rts

; ---------------------------------------------------------------------------
; Map access

; A mod 30.
mod30:
    cmp #30
    bcc @done
    sbc #30
    jmp mod30
@done:
    rts

; tmp3 = A * map_w (map_w is 32 x map_k). Clobbers X.
row_times_w:
    ldx #5                  ; x 32
    bne times_32k
; tmp3 = A * map_w / 2 (an area row).
row_times_half_w:
    ldx #4                  ; x 16
times_32k:
    sta tmp3
    lda #0
    sta tmp3+1
@shift:
    asl tmp3
    rol tmp3+1
    dex
    bne @shift
    lda tmp3
    sta mul
    lda tmp3+1
    sta mul+1
    ldx map_k
@add:
    dex
    beq @done
    lda tmp3
    clc
    adc mul
    sta tmp3
    lda tmp3+1
    adc mul+1
    sta tmp3+1
    jmp @add
@done:
    rts

; ptr2 = start of map row A.
map_row_addr:
    jsr row_times_w
    lda tmp3
    clc
    adc map_base
    sta ptr2
    lda tmp3+1
    adc map_base+1
    sta ptr2+1
    rts

; ptr2 = start of area row A.
area_row_addr:
    jsr row_times_half_w
    lda tmp3
    clc
    adc area_base
    sta ptr2
    lda tmp3+1
    adc area_base+1
    sta ptr2+1
    rts

; A = tile number at map (pt_x, pt_y), a world pixel. Clobbers X, Y.
tile_at:
    lda pt_y+1              ; row = pt_y / 8
    asl a
    asl a
    asl a
    asl a
    asl a
    sta tmp
    lda pt_y
    lsr a
    lsr a
    lsr a
    ora tmp
    jsr map_row_addr
    lda pt_x+1              ; column = pt_x / 8
    asl a
    asl a
    asl a
    asl a
    asl a
    sta tmp
    lda pt_x
    lsr a
    lsr a
    lsr a
    ora tmp
    tay
    lda (ptr2),y
    rts

; ---------------------------------------------------------------------------
; Drawing the map into the nametables

; Queue er_len tiles from (ptr2) for map row er_row, starting at map column
; er_col. Splits where the row crosses from one nametable to the other.
emit_row:
    lda er_row
    jsr mod30
    sta nt_row
    lda #0
    sta er_src
@segment:
    lda er_col              ; tiles left in this nametable's row
    and #31
    sta tmp
    lda #32
    sec
    sbc tmp
    cmp er_len
    bcc @run
    lda er_len
@run:
    sta er_run
    lda er_col              ; address high: $20 + nametable * 4 + row / 8
    lsr a
    lsr a
    lsr a
    and #4
    ora #$20
    sta tmp3
    lda nt_row
    lsr a
    lsr a
    lsr a
    ora tmp3
    sta tmp3
    lda nt_row              ; address low: row * 32 + column
    asl a
    asl a
    asl a
    asl a
    asl a
    ora tmp
    tax
    lda tmp3
    ldy er_run
    jsr vb_begin
    ldy er_src
@copy:
    lda (ptr2),y
    jsr vb_byte
    iny
    dec er_run
    bne @copy
    sty tmp                 ; how many were sent
    lda tmp
    sec
    sbc er_src
    sta er_run
    sty er_src
    lda er_col
    clc
    adc er_run
    sta er_col
    lda er_len
    sec
    sbc er_run
    sta er_len
    bne @segment
    rts

; Draw map row er_row across the camera's view: tiles and colour areas.
stream_row_view:
    lda cam_col
    sta er_col
    lda map_w               ; 33 columns, or to the map's edge
    sec
    sbc cam_col
    cmp #33
    bcc @len
    lda #33
@len:
    sta er_len
; Draw er_len tiles of map row er_row from column er_col, with their areas.
stream_row:
    lda er_col
    sta q_col               ; remember for the areas
    lda er_len
    sta count
    lda er_row
    jsr map_row_addr
    lda ptr2                ; ptr2 = the first tile
    clc
    adc er_col
    sta ptr2
    bcc @tiles
    inc ptr2+1
@tiles:
    jsr emit_row
    lda er_row              ; then the 16x16 areas along it
    lsr a
    sta q_row
    lda q_col               ; from column / 2 to (column + count - 1) / 2
    clc
    adc count
    sec
    sbc #1
    lsr a
    sta count               ; last area column
    lsr q_col
@area:
    jsr attr_from_map
    lda q_col
    cmp count
    beq @done
    inc q_col
    jmp @area
@done:
    jmp attr_flush

; Draw map column er_col for the rows in view, with its areas.
stream_col:
    lda cam_row
    jsr map_row_addr        ; ptr2 = row cam_row
    lda cam_row
    jsr mod30
    sta nt_row
    ; first segment: nametable rows nt_row..29, then rows 0..nt_row-1
    lda #30
    sec
    sbc nt_row
    sta er_run
    jsr col_segment
    lda nt_row
    beq @areas
    sta er_run
    lda #0
    sta nt_row
    jsr col_segment
@areas:
    lda er_col
    lsr a
    sta q_col
    lda cam_row
    lsr a
    sta q_row
    clc
    adc #15
    sta count               ; area rows cam_row/2 .. +15
    lda cam_row             ; (the last one only if the view reaches it)
    and #1
    bne @area
    dec count
@area:
    jsr attr_from_map
    inc q_row
    lda q_row
    cmp count
    bcc @area
    beq @area
    jmp attr_flush

; Queue er_run tiles down nametable column er_col from row nt_row, reading
; map column er_col from ptr2 row by row (ptr2 moves on).
col_segment:
    lda er_col              ; address as in emit_row
    lsr a
    lsr a
    lsr a
    and #4
    ora #$20
    sta tmp3
    lda nt_row
    lsr a
    lsr a
    lsr a
    ora tmp3
    sta tmp3
    lda er_col
    and #31
    sta tmp
    lda nt_row
    asl a
    asl a
    asl a
    asl a
    asl a
    ora tmp
    tax
    lda er_run
    ora #$80                ; step down the column
    tay
    lda tmp3
    jsr vb_begin
@tile:
    ldy er_col
    lda (ptr2),y
    jsr vb_byte
    lda ptr2                ; next map row
    clc
    adc map_w
    sta ptr2
    bcc @next
    inc ptr2+1
@next:
    dec er_run
    bne @tile
    rts

; Draw the whole view with the screen off (scene load).
draw_whole_view:
    ldx #127
    lda #0
@clear:
    sta attr_sh,x
    dex
    bpl @clear
    lda cam_row
    sta text_row            ; (borrowed as a loop counter)
@row:
    lda text_row
    sta er_row
    jsr stream_row_view
    jsr vb_commit
    jsr vb_flush
    inc text_row
    lda text_row
    sec
    sbc cam_row
    cmp #30
    bcc @row
    rts

; ---------------------------------------------------------------------------
; Colour areas

; Area (q_col, q_row) takes its palette from the map.
attr_from_map:
    lda q_row
    jsr area_row_addr
    ldy q_col
    lda (ptr2),y
; Area (q_col, q_row) gets palette A: update attr_sh and queue the byte.
attr_set:
    sta tmp                 ; palette
    lda q_row
    jsr mod30
    cmp #15
    bcc @in_table
    sbc #15                 ; 15 areas down a nametable
@in_table:
    sta tmp3                ; area row in the nametable
    lsr a                   ; attribute row
    asl a
    asl a
    asl a
    sta tmp3+1              ; * 8
    lda q_col
    and #15
    lsr a                   ; attribute column
    ora tmp3+1
    sta tmp3+1
    lda q_col               ; nametable 1 -> + 64
    and #16
    asl a
    asl a
    ora tmp3+1
    sta tmp3+1              ; index into attr_sh
    lda tmp3                ; corner: bottom * 2 + right
    and #1
    asl a
    sta tmp2
    lda q_col
    and #1
    ora tmp2
    tay
    lda tmp
    ldx quad_shift,y
    beq @shifted
@shift:
    asl a
    dex
    bne @shift
@shifted:
    sta tmp
    ldx tmp3+1
    lda attr_sh,x
    and quad_mask,y
    ora tmp
    sta attr_sh,x
    txa
    cmp pend_attr           ; same byte as the last area? send it once
    beq @same
    pha
    jsr attr_flush
    pla
    sta pend_attr
@same:
    rts

; Queue the attribute byte waiting in pend_attr.
attr_flush:
    lda pend_attr
    cmp #$FF
    beq @none
    and #64                 ; nametable 1?
    lsr a
    lsr a
    lsr a
    lsr a
    ora #$23
    sta tmp3
    lda pend_attr
    and #63
    ora #$C0
    tax
    lda tmp3
    ldy #1
    jsr vb_begin
    ldx pend_attr
    lda attr_sh,x
    jsr vb_byte
    lda #$FF
    sta pend_attr
@none:
    rts
