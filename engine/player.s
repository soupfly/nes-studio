; The player: moving with the d-pad, colliding with the map and actors,
; drawing, and the things the player's feet set off (exits, triggers) or
; their facing reaches (talking). Positions are 16-bit world pixels.

.segment "CODE"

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
    lda player_x            ; already at the right edge?
    cmp lim_x
    lda player_xh
    sbc lim_x+1
    bcs @vertical
    lda player_x
    clc
    adc #1
    sta test_x
    lda player_xh
    adc #0
    sta test_x+1
    jmp @try_x
@check_left:
    lda buttons
    and #BTN_LEFT
    beq @vertical
    lda #FACE_LEFT
    sta facing
    inc moving
    lda player_x
    ora player_xh
    beq @vertical           ; at the left edge
    lda player_x
    sec
    sbc #1
    sta test_x
    lda player_xh
    sbc #0
    sta test_x+1
@try_x:
    lda player_y
    sta test_y
    lda player_yh
    sta test_y+1
    jsr box_blocked
    bcs @vertical
    lda test_x
    sta player_x
    lda test_x+1
    sta player_xh

@vertical:                  ; --- vertical (wins the facing when diagonal)
    lda buttons
    and #BTN_DOWN
    beq @check_up
    lda #FACE_DOWN
    sta facing
    inc moving
    lda player_y            ; at the bottom edge?
    cmp lim_y
    lda player_yh
    sbc lim_y+1
    bcs @done
    lda player_y
    clc
    adc #1
    sta test_y
    lda player_yh
    adc #0
    sta test_y+1
    jmp @try_y
@check_up:
    lda buttons
    and #BTN_UP
    beq @done
    lda #FACE_UP
    sta facing
    inc moving
    lda player_yh           ; at the top (y 8)?
    bne @up_ok
    lda player_y
    cmp #9
    bcc @done
@up_ok:
    lda player_y
    sec
    sbc #1
    sta test_y
    lda player_yh
    sbc #0
    sta test_y+1
@try_y:
    lda player_x
    sta test_x
    lda player_xh
    sta test_x+1
    jsr box_blocked
    bcs @done
    lda test_y
    sta player_y
    lda test_y+1
    sta player_yh
@done:
    lda moving
    beq @still
    inc anim
    rts
@still:
    lda #0
    sta anim
    rts

; Carry set if feet at (test_x, test_y) would touch a solid tile, a shown
; actor other than ignore_actor, or (for an actor) the player.
box_blocked:
    lda test_x
    clc
    adc #HIT_L
    sta feet_l
    lda test_x+1
    adc #0
    sta feet_l+1
    lda test_x
    clc
    adc #HIT_R
    sta feet_r
    lda test_x+1
    adc #0
    sta feet_r+1
    lda test_y
    clc
    adc #HIT_T
    sta feet_t
    lda test_y+1
    adc #0
    sta feet_t+1
    lda test_y
    clc
    adc #HIT_B
    sta feet_b
    lda test_y+1
    adc #0
    sta feet_b+1
    lda feet_l              ; top-left
    sta pt_x
    lda feet_l+1
    sta pt_x+1
    lda feet_t
    sta pt_y
    lda feet_t+1
    sta pt_y+1
    jsr point_solid
    bcs @hit
    lda feet_r              ; top-right
    sta pt_x
    lda feet_r+1
    sta pt_x+1
    jsr point_solid
    bcs @hit
    lda feet_b              ; bottom-right
    sta pt_y
    lda feet_b+1
    sta pt_y+1
    jsr point_solid
    bcs @hit
    lda feet_l              ; bottom-left
    sta pt_x
    lda feet_l+1
    sta pt_x+1
    jsr point_solid
    bcs @hit
    jmp actor_overlap
@hit:
    rts

; Carry set if the map tile under world pixel (pt_x, pt_y) is solid.
point_solid:
    jsr tile_at
    tay
    lda solid_table,y
    lsr a                   ; bit 0 -> carry
    rts

; Carry set if the feet box overlaps a shown actor other than ignore_actor,
; or the player when an actor is the one moving.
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
    lda act_xh,x
    sta ax+1
    lda act_y,x
    sta ay
    lda act_yh,x
    sta ay+1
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
    lda player_xh
    sta ax+1
    lda player_y
    sta ay
    lda player_yh
    sta ay+1
    jmp body_hit
@none:
    clc
@hit:
    rts

; Carry set if a 16x16 body at (ax, ay), solid from ACTOR_TOP down, overlaps
; the feet box. Keeps X.
body_hit:
    lda feet_r              ; feet_r >= ax
    cmp ax
    lda feet_r+1
    sbc ax+1
    bcc @miss
    lda ax                  ; ax + 15 >= feet_l
    clc
    adc #15
    sta tmp3
    lda ax+1
    adc #0
    sta tmp3+1
    lda tmp3
    cmp feet_l
    lda tmp3+1
    sbc feet_l+1
    bcc @miss
    lda ay                  ; feet_b >= ay + ACTOR_TOP
    clc
    adc #ACTOR_TOP
    sta tmp3
    lda ay+1
    adc #0
    sta tmp3+1
    lda feet_b
    cmp tmp3
    lda feet_b+1
    sbc tmp3+1
    bcc @miss
    lda ay                  ; ay + 15 >= feet_t
    clc
    adc #15
    sta tmp3
    lda ay+1
    adc #0
    sta tmp3+1
    lda tmp3
    cmp feet_t
    lda tmp3+1
    sbc feet_t+1
    bcc @miss
    sec
    rts
@miss:
    clc
    rts

; ---------------------------------------------------------------------------
; Drawing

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
    sta tmp2
    lda player_x
    sec
    sbc cam_x
    sta spr_x
    lda player_xh
    sbc cam_x+1
    sta spr_x+1
    lda player_y
    sec
    sbc cam_y
    sta spr_y
    lda player_yh
    sbc cam_y+1
    sta spr_y+1
    ldx #0
    jmp put_meta

; Write a 16x16 sprite (tiles tmp, +1, +16, +17, attr tmp2) at screen
; position (spr_x, spr_y) (16-bit, may be off screen) to OAM at offset X,
; and move X on by 16. Each 8x8 quarter off the screen is hidden; attribute
; bit $40 mirrors it.
put_meta:
    lda spr_y+1             ; OAM Y for the top row
    bne @top_off
    lda spr_y
    cmp #240
    bcs @top_off
    sec
    sbc #1
    jmp @top
@top_off:
    lda #$FF
@top:
    sta oam_top
    lda spr_y               ; and the bottom row
    clc
    adc #8
    sta tmp3
    lda spr_y+1
    adc #0
    bne @bottom_off
    lda tmp3
    cmp #240
    bcs @bottom_off
    sec
    sbc #1
    jmp @bottom
@bottom_off:
    lda #$FF
@bottom:
    sta oam_bot
    lda #0                  ; columns on screen?
    sta x_left
    sta x_right
    lda spr_x+1
    bne @left_done
    inc x_left
@left_done:
    lda spr_x
    clc
    adc #8
    lda spr_x+1
    adc #0
    bne @right_done
    inc x_right
@right_done:
    lda oam_top
    ldy x_left
    bne @q0
    lda #$FF
@q0:
    sta oam+0,x
    lda oam_top
    ldy x_right
    bne @q1
    lda #$FF
@q1:
    sta oam+4,x
    lda oam_bot
    ldy x_left
    bne @q2
    lda #$FF
@q2:
    sta oam+8,x
    lda oam_bot
    ldy x_right
    bne @q3
    lda #$FF
@q3:
    sta oam+12,x
    lda spr_x
    sta oam+3,x
    sta oam+11,x
    clc
    adc #8
    sta oam+7,x
    sta oam+15,x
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

; ---------------------------------------------------------------------------
; Exits, triggers and talking

; pt_x, pt_y = the map tile under the middle of the player's feet.
feet_tile:
    lda player_x
    clc
    adc #8
    sta tmp3
    lda player_xh
    adc #0
    jsr div8
    sta pt_x
    lda player_y
    clc
    adc #12
    sta tmp3
    lda player_yh
    adc #0
    jsr div8
    sta pt_y
    rts

; A = (A:tmp3) / 8, for values under 2048.
div8:
    asl a
    asl a
    asl a
    asl a
    asl a
    sta tmp
    lda tmp3
    lsr a
    lsr a
    lsr a
    ora tmp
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
    sta player_xh
    iny
    lda (ptr),y
    sta player_y
    iny
    lda (ptr),y
    sta player_yh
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

; A was pressed: if an actor is just in front of the player, it turns to
; face them (if it has a walk sheet) and its script runs.
try_talk:
    ldx facing
    lda player_x
    clc
    adc probe_dx,x
    sta pt_x
    lda player_xh
    adc probe_dxh,x
    sta pt_x+1
    lda player_y
    clc
    adc probe_dy,x
    sta pt_y
    lda player_yh
    adc #0
    sta pt_y+1
    ldx #0
@loop:
    cpx actor_n
    beq @none
    lda act_flags,x
    and #AF_HIDDEN
    bne @next
    lda pt_x                ; 0 <= pt_x - actor x < 16?
    sec
    sbc act_x,x
    sta tmp
    lda pt_x+1
    sbc act_xh,x
    bne @next
    lda tmp
    cmp #16
    bcs @next
    lda pt_y
    sec
    sbc act_y,x
    sta tmp
    lda pt_y+1
    sbc act_yh,x
    bne @next
    lda tmp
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
    stx tmp                 ; its script pointer is at 1 + X*11 + 9
    txa
    asl a
    sta tmp2                ; X*2
    asl a
    asl a                   ; X*8
    clc
    adc tmp2
    clc
    adc tmp                 ; X*11
    clc
    adc #10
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
