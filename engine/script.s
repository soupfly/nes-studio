; Scripts: bytecode at script_ptr, run until OP_END. The player waits.
; Opcodes are listed in main.s; tools/script.py writes them.

.segment "CODE"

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

; scene, x (2), y (2)
op_scene:
    ldy #2
    lda (script_ptr),y
    sta player_x
    iny
    lda (script_ptr),y
    sta player_xh
    iny
    lda (script_ptr),y
    sta player_y
    iny
    lda (script_ptr),y
    sta player_yh
    ldy #1
    lda (script_ptr),y
    jmp load_scene          ; ends the script: the rest is in the old scene's bank

op_sound:
    ldy #1
    lda (script_ptr),y
    jsr play_sfx
    lda #2
    jmp script_next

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
    lda #TEXT_COL
    sta line_col
    lda #LINE_CHARS
    sta line_len
    lda #BOX_LINE0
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
    adc #BOX_ANSWER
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

; actor, x (2), y (2): walk an actor (or the player) there, waiting until it
; arrives. The camera follows.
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
    sta act_txh,x
    iny
    lda (script_ptr),y
    sta act_ty,x
    iny
    lda (script_ptr),y
    sta act_tyh,x
    lda act_flags,x
    ora #AF_WALKING | AF_SCRIPTED
    sta act_flags,x
    stx act_move
@actor_walk:
    ldx act_move
    jsr step_actor
    jsr refresh
    jsr wait_frame
    ldx act_move
    lda act_flags,x
    and #AF_WALKING
    bne @actor_walk
    jsr draw_actors
    lda #6
    jmp script_next
@player:
    iny
    lda (script_ptr),y
    sta move_tx
    iny
    lda (script_ptr),y
    sta move_tx+1
    iny
    lda (script_ptr),y
    sta move_ty
    iny
    lda (script_ptr),y
    sta move_ty+1
@player_walk:
    jsr step_player
    php
    jsr refresh
    jsr wait_frame
    plp
    bcc @player_walk
    lda #6
    jmp script_next

; One pixel of a scripted player walk (across first, then up or down).
; Carry set once there.
step_player:
    lda player_xh
    cmp move_tx+1
    bne @across
    lda player_x
    cmp move_tx
    beq @vertical
@across:
    lda player_x
    cmp move_tx
    lda player_xh
    sbc move_tx+1
    bcc @right
    lda player_x
    bne @left
    dec player_xh
@left:
    dec player_x
    lda #FACE_LEFT
    bne @stepped
@right:
    inc player_x
    bne @right_done
    inc player_xh
@right_done:
    lda #FACE_RIGHT
    bne @stepped
@vertical:
    lda player_yh
    cmp move_ty+1
    bne @upright
    lda player_y
    cmp move_ty
    beq @there
@upright:
    lda player_y
    cmp move_ty
    lda player_yh
    sbc move_ty+1
    bcc @down
    lda player_y
    bne @up
    dec player_yh
@up:
    dec player_y
    lda #FACE_UP
    bne @stepped
@down:
    inc player_y
    bne @down_done
    inc player_yh
@down_done:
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
