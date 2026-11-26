; Music. play_song runs from the main code; music_update runs in the NMI.

; A = song number, or $FF to stop. Leaves a song alone if it's already playing.
play_song:
    cmp #MUSIC_STOP
    beq stop_music
    cmp #SONG_COUNT
    bcs stop_music          ; no such song
    cmp mus_song
    bne @start
    ldx mus_on
    bne @done               ; already playing
@start:
    ldx #0
    stx mus_on              ; the NMI keeps out while we set up
    sta mus_song
    tax
    lda song_lo,x
    sta ptr
    lda song_hi,x
    sta ptr+1
    ldy #0
    lda (ptr),y
    sta mus_loop
    iny
    ldx #0
@channel:
    lda (ptr),y
    sta mus_ctrl,x
    iny
    lda (ptr),y
    sta mus_ptr,x
    sta mus_start,x
    iny
    lda (ptr),y
    sta mus_ptr+1,x
    sta mus_start+1,x
    iny
    lda #1
    sta mus_timer,x         ; first notes on the next frame
    inx
    inx
    cpx #8
    bne @channel
    jsr silence_all
    lda #1
    sta mus_on
@done:
    rts

stop_music:
    lda #0
    sta mus_on
    lda #$FF
    sta mus_song
silence_all:
    lda #$30                ; constant volume 0
    sta $4000
    sta $4004
    sta $400C
    lda #$80                ; triangle: linear counter 0
    sta $4008
    sta $400B
    rts

music_update:
    lda mus_on
    beq @done
    ldx #0
@channel:
    dec mus_timer,x
    bne @next
    jsr mus_event
    lda mus_on
    beq @done               ; the song ended
@next:
    inx
    inx
    cpx #8
    bne @channel
@done:
    rts

; Read the next (note, frames) pair for channel X.
mus_event:
    lda (mus_ptr,x)
    cmp #$FF
    bne @event
    lda mus_loop            ; end of the stream
    beq @stop
    lda mus_start,x
    sta mus_ptr,x
    lda mus_start+1,x
    sta mus_ptr+1,x
    jmp mus_event
@stop:
    lda #0
    sta mus_on
    jmp silence_all
@event:
    sta mus_note
    jsr mus_advance
    lda (mus_ptr,x)
    sta mus_timer,x
    jsr mus_advance
    ldy mus_note
    cpy #$FE
    beq @hold
    jmp play_note
@hold:
    rts

mus_advance:
    inc mus_ptr,x
    bne @done
    inc mus_ptr+1,x
@done:
    rts

; Start note Y (0 = silence) on channel X.
play_note:
    cpx #2
    beq @pulse2
    bcs @not_pulse
    tya                     ; pulse 1
    beq @pulse1_off
    lda mus_ctrl,x
    sta $4000
    lda period_lo-1,y
    sta $4002
    lda period_hi-1,y
    sta $4003
    rts
@pulse1_off:
    lda #$30
    sta $4000
    rts
@pulse2:
    tya
    beq @pulse2_off
    lda mus_ctrl,x
    sta $4004
    lda period_lo-1,y
    sta $4006
    lda period_hi-1,y
    sta $4007
    rts
@pulse2_off:
    lda #$30
    sta $4004
    rts
@not_pulse:
    cpx #4
    bne @noise
    tya                     ; triangle
    beq @triangle_off
    lda #$FF                ; linear counter on, as long as possible
    sta $4008
    lda period_lo-1,y
    sta $400A
    lda period_hi-1,y
    sta $400B
    rts
@triangle_off:
    lda #$80
    sta $4008
    sta $400B
    rts
@noise:
    tya
    beq @noise_off
    and #$0F                ; note picks one of 16 pitches
    eor #$0F
    sta $400E
    lda mus_ctrl,x
    sta $400C
    lda #$08
    sta $400F
    rts
@noise_off:
    lda #$30
    sta $400C
    rts

