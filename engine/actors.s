; Actors (copied into the act_* arrays when a scene loads, so they can move,
; turn and hide) and the scene's plain sprites. Positions are 16-bit world
; pixels; everything is drawn relative to the camera.

.segment "CODE"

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
    sta act_xh,x
    sta act_hxh,x
    iny
    lda (actors),y
    sta act_y,x
    sta act_hy,x
    iny
    lda (actors),y
    sta act_yh,x
    sta act_hyh,x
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
    lda (actors),y
    sta act_clock,x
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

; Write every actor's 4 sprites to OAM from slot 4 (hidden ones off screen).
draw_actors:
    lda #0
    sta act_i
@loop:
    ldy act_i
    cpy actor_n
    bne @actor
    rts
@actor:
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
    beq @shown
    jmp @hidden
@shown:
    lda act_x,y             ; screen position
    sec
    sbc cam_x
    sta spr_x
    lda act_xh,y
    sbc cam_x+1
    sta spr_x+1
    lda act_y,y
    sec
    sbc cam_y
    sta spr_y
    lda act_yh,y
    sbc cam_y+1
    sta spr_y+1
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
    jmp @look
@picture:                   ; one picture: maybe a looping animation
    lda act_clock,y
    cmp #NO_CLOCK
    beq @look
    stx oam_save
    tax
    lda clk_frame,x         ; frames are 16x16, 2 tiles apart
    asl a
    clc
    adc tmp
    sta tmp
    ldx oam_save
@look:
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

; The scene's plain 8x8 sprites, after the actors in OAM.
draw_decor:
    lda actor_n
    asl a
    asl a
    asl a
    asl a
    clc
    adc #16
    tax                     ; X = OAM offset
    ldy #0
    lda (scene_spr),y
    sta count
    iny
@loop:
    lda count
    beq @done
    dec count
    lda (scene_spr),y       ; x - cam_x
    sec
    sbc cam_x
    sta spr_x
    iny
    lda (scene_spr),y
    sbc cam_x+1
    sta spr_x+1
    iny
    lda (scene_spr),y       ; y - cam_y
    sec
    sbc cam_y
    sta spr_y
    iny
    lda (scene_spr),y
    sbc cam_y+1
    iny
    ora spr_x+1             ; off screen?
    bne @off
    lda spr_y
    cmp #240
    bcs @off
    sec
    sbc #1
    sta oam,x
    lda spr_x
    sta oam+3,x
    jmp @look
@off:
    lda #$FF
    sta oam,x
@look:
    lda (scene_spr),y       ; tile
    sta oam+1,x
    iny
    lda (scene_spr),y       ; attr
    sta oam+2,x
    iny
    lda (scene_spr),y       ; animation clock: add its frame to the tile
    iny
    cmp #NO_CLOCK
    beq @still
    sty tmp
    tay
    lda clk_frame,y
    clc
    adc oam+1,x
    sta oam+1,x
    ldy tmp
@still:
    inx
    inx
    inx
    inx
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

; Choose a random step of 16 pixels for wanderer X, staying near home and
; inside the map.
wander_step:
    jsr random
    and #63
    clc
    adc #40
    sta act_timer,x         ; next decision in 40-103 frames
    jsr random
    and #3
    tay
    lda act_x,x             ; target in tmp3 (x) and ay (y)
    clc
    adc wander_dx,y
    sta tmp3
    lda act_xh,x
    adc wander_dxh,y
    sta tmp3+1
    lda act_y,x
    clc
    adc wander_dy,y
    sta ay
    lda act_yh,x
    adc wander_dyh,y
    sta ay+1
    lda tmp3                ; within WANDER_RANGE of home across?
    sec
    sbc act_hx,x
    sta tmp
    lda tmp3+1
    sbc act_hxh,x
    sta tmp2
    lda tmp
    clc
    adc #WANDER_RANGE
    sta tmp
    lda tmp2
    adc #0
    bne @stay
    lda tmp
    cmp #WANDER_RANGE * 2 + 1
    bcs @stay
    lda ay                  ; and down?
    sec
    sbc act_hy,x
    sta tmp
    lda ay+1
    sbc act_hyh,x
    sta tmp2
    lda tmp
    clc
    adc #WANDER_RANGE
    sta tmp
    lda tmp2
    adc #0
    bne @stay
    lda tmp
    cmp #WANDER_RANGE * 2 + 1
    bcs @stay
    lda lim_x               ; inside the map? (a step below 0 wraps to $FFxx)
    cmp tmp3
    lda lim_x+1
    sbc tmp3+1
    bcc @stay
    lda lim_y
    cmp ay
    lda lim_y+1
    sbc ay+1
    bcc @stay
    lda ay+1
    bne @inside
    lda ay
    cmp #8
    bcc @stay
@inside:
    lda tmp3
    sta act_tx,x
    lda tmp3+1
    sta act_txh,x
    lda ay
    sta act_ty,x
    lda ay+1
    sta act_tyh,x
    lda act_flags,x
    ora #AF_WALKING
    sta act_flags,x
@stay:
    rts

; One pixel towards actor X's target (across first, then up or down). A
; wanderer stops at walls, the player and other actors; a scripted walk
; goes through. Keeps X.
step_actor:
    lda act_y,x             ; test_y = y, test_x = x to start with
    sta test_y
    lda act_yh,x
    sta test_y+1
    lda act_x,x
    sta test_x
    lda act_xh,x
    sta test_x+1
    cmp act_txh,x           ; same column? (high bytes, then low)
    bne @across
    lda act_x,x
    cmp act_tx,x
    beq @vertical
@across:
    lda act_x,x
    cmp act_tx,x
    lda act_xh,x
    sbc act_txh,x
    bcc @right
    lda #FACE_LEFT
    sta act_face,x
    lda test_x
    sec
    sbc #1
    sta test_x
    lda test_x+1
    sbc #0
    sta test_x+1
    jmp @try
@right:
    lda #FACE_RIGHT
    sta act_face,x
    inc test_x
    bne @try
    inc test_x+1
    jmp @try
@vertical:
    lda act_yh,x
    cmp act_tyh,x
    bne @upright
    lda act_y,x
    cmp act_ty,x
    beq @stop
@upright:
    lda act_y,x
    cmp act_ty,x
    lda act_yh,x
    sbc act_tyh,x
    bcc @down
    lda #FACE_UP
    sta act_face,x
    lda test_y
    sec
    sbc #1
    sta test_y
    lda test_y+1
    sbc #0
    sta test_y+1
    jmp @try
@down:
    lda #FACE_DOWN
    sta act_face,x
    inc test_y
    bne @try
    inc test_y+1
@try:
    lda act_flags,x
    and #AF_SCRIPTED
    bne @go
    stx ignore_actor
    jsr box_blocked
    ldx ignore_actor
    bcs @stop
@go:
    lda test_x
    sta act_x,x
    lda test_x+1
    sta act_xh,x
    lda test_y
    sta act_y,x
    lda test_y+1
    sta act_yh,x
    inc act_anim,x
    rts
@stop:
    lda act_flags,x
    and #<~(AF_WALKING | AF_SCRIPTED)
    sta act_flags,x
    lda #0
    sta act_anim,x
    rts
