; Text boxes and choice menus.
;
; The box is a banner across the bottom of the screen, BOX_ROWS tall and
; BOX_COLS wide, drawn into the nametables where the camera is looking. It
; starts on screen row 18 or 19, whichever puts its first map row on an even
; row, so it covers whole 16x16 colour areas (which it turns to palette 3)
; without tinting the map around it. Closing it draws the map back.

.segment "CODE"

; Show each page of the text at text_ptr in a text box, waiting for A after
; each, then put the scene back. Runs its own frame loop.
show_text:
    jsr open_box
    ldy #0
    lda (text_ptr),y
    sta pages
    jsr next_text_byte
    lda #TEXT_COL
    sta line_col
    lda #LINE_CHARS
    sta line_len
@page:
    lda #BOX_LINE0
    sta text_row
@line:
    lda text_row
    jsr put_line
    inc text_row
    inc text_row
    lda text_row
    cmp #BOX_LINE0 + PAGE_LINES * 2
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

next_text_byte:
    inc text_ptr
    bne @done
    inc text_ptr+1
@done:
    rts

; Draw the empty box (one row per frame) and hide the sprites under it.
open_box:
    inc in_text
    lda cam_row             ; first box row on an even map row
    clc
    adc #19
    and #1
    beq @row19
    lda #18
    bne @top
@row19:
    lda #19
@top:
    sta box_top
    lda cam_col
    and #$FE
    sta box_col
    jsr hide_box_sprites

    lda #0
    sta text_row
@row:
    ldx #BOX_COLS - 1       ; the row's tiles
    lda #TILE_SPACE
    ldy text_row
    bne @not_top
    lda #BOX_T
@not_top:
    cpy #BOX_ROWS - 1
    bne @fill
    lda #BOX_B
@fill:
    sta row_buf,x
    dex
    bpl @fill
    jsr box_row_at          ; er_row, er_col for this row
    lda #BOX_COLS
    sta er_len
    lda #<row_buf
    sta ptr2
    lda #>row_buf
    sta ptr2+1
    jsr emit_row
    jsr vb_wait
    inc text_row
    lda text_row
    cmp #BOX_ROWS
    bne @row

    lda cam_row             ; and its colour areas, a row of them a frame
    clc
    adc box_top
    lsr a
    sta q_row
    lda #BOX_ROWS / 2
    sta count
@area_row:
    lda box_col
    lsr a
    sta q_col
    lda #BOX_COLS / 2
    sta num                 ; (borrowed as a counter)
@area:
    lda #3
    jsr attr_set
    inc q_col
    dec num
    bne @area
    jsr attr_flush
    jsr vb_wait
    inc q_row
    dec count
    bne @area_row
    rts

; er_row, er_col = the map position of box row text_row's first tile.
box_row_at:
    lda cam_row
    clc
    adc box_top
    clc
    adc text_row
    sta er_row
    lda box_col
    sta er_col
    rts

; Draw the map back where the box was, a row a frame, and the sprites.
close_box:
    lda #0
    sta text_row
@row:
    jsr box_row_at
    lda map_w               ; 34 tiles, or to the map's edge
    sec
    sbc box_col
    cmp #BOX_COLS
    bcc @len
    lda #BOX_COLS
@len:
    sta er_len
    jsr stream_row
    jsr vb_wait
    inc text_row
    lda text_row
    cmp #BOX_ROWS
    bne @row
    jsr draw_player
    jsr draw_actors
    jsr draw_decor
    lda #0
    sta in_text
    sta pressed
    rts

; Hide sprites that would cover the box (OAM Y at or below its top).
hide_box_sprites:
    lda cam_y
    and #7
    sta tmp
    lda box_top             ; the box's top on screen, less a sprite's height
    asl a
    asl a
    asl a
    sec
    sbc tmp
    sec
    sbc #8
    sta tmp
    ldx #0
@loop:
    lda oam,x
    cmp tmp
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

; Draw line_len bytes of text from text_ptr on box row A, starting at screen
; column line_col, and move text_ptr past them. A byte below VAR_MARK_END
; prints that variable as a number; the line is cut at line_len tiles (only
; padding spaces can reach that far).
put_line:
    sta line_row
    ldx line_len
    lda #TILE_SPACE
@blank:
    dex
    sta line_buf,x
    bne @blank
    ldx #0                  ; X = tile being written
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
    cpx line_len
    bcs @next
    sta line_buf,x
    inx
@next:
    jsr next_text_byte
    dec line_left
    bne @char
    lda line_row
    ldx line_col
    ldy line_len
; Send Y tiles from line_buf to box row A, screen column X, and wait a frame.
put_tiles:
    sty er_len
    sta tmp
    txa
    clc
    adc cam_col
    sta er_col
    lda cam_row
    clc
    adc box_top
    clc
    adc tmp
    sta er_row
    lda #<line_buf
    sta ptr2
    lda #>line_buf
    sta ptr2+1
    jsr emit_row
    jmp vb_wait

; Write variable A in decimal at line_buf+X, without leading zeros; X moves on.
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
    cpx line_len
    bcs @done
    sta line_buf,x
    inx
@done:
    rts

; The choice cursor, at the current answer's row.
draw_cursor:
    lda #TILE_CURSOR
    bne put_cursor
erase_cursor:
    lda #TILE_SPACE
put_cursor:
    sta line_buf
    lda choice_i
    clc
    adc #BOX_ANSWER
    ldx #CHOICE_COL - 2
    ldy #1
    jmp put_tiles
