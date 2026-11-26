; Music and sound effects. play_song and play_sfx run from the main code;
; music_update and sfx_update run in the NMI. A sound effect borrows pulse 2
; or the noise channel: while it plays the music leaves that channel alone,
; and when it ends the channel gets the music's current note back.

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
    tya
    sta mus_cur,x           ; remember it for when a sound effect ends
    cpx #2                  ; is a sound effect using this channel?
    bne @not_p2
    lda sfx_chan
    cmp #1
    beq @borrowed
@not_p2:
    cpx #6
    bne @free
    lda sfx_chan
    cmp #2
    bne @free
@borrowed:
    rts
@free:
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


; A = sound number: start it, replacing any sound already playing.
play_sfx:
    cmp #SOUND_COUNT
    bcs @done
    pha
    jsr sfx_release         ; the NMI keeps out from here (sfx_chan = 0)
    pla
    tax
    lda sound_lo,x
    sta sfx_ptr
    lda sound_hi,x
    sta sfx_ptr+1
    ldy #0
    lda (sfx_ptr),y         ; channel: 0 pulse, 1 noise
    clc
    adc #1
    sta sfx_new
    inc sfx_ptr
    bne @ptr
    inc sfx_ptr+1
@ptr:
    lda #1
    sta sfx_timer           ; first step on the next frame
    lda #$FF
    sta sfx_hi
    lda sfx_new
    sta sfx_chan            ; 1 = pulse 2, 2 = noise
@done:
    rts

; Give a borrowed channel back to the music (or silence it).
sfx_release:
    lda sfx_chan
    beq @done
    ldx #0
    stx sfx_chan
    ldx #2                  ; pulse 2
    cmp #1
    beq @restore
    ldx #6                  ; noise
@restore:
    lda mus_on
    beq @silence
    ldy mus_cur,x
    jmp play_note
@silence:
    lda #$30
    cpx #2
    bne @noise
    sta $4004
    rts
@noise:
    sta $400C
@done:
    rts

; Next step of the sound effect: frames, volume/duty, pitch.
sfx_update:
    lda sfx_chan
    beq @done
    dec sfx_timer
    bne @done
    ldy #0
    lda (sfx_ptr),y         ; frames (0 = the end)
    beq sfx_release
    sta sfx_timer
    iny
    lda (sfx_ptr),y
    ldx sfx_chan
    cpx #2
    beq @noise
    sta $4004               ; pulse 2
    iny
    lda (sfx_ptr),y
    sta $4006
    iny
    lda (sfx_ptr),y
    cmp sfx_hi              ; writing the high byte restarts the wave: only on change
    beq @same
    sta sfx_hi
    sta $4007
@same:
    lda #4
    bne @advance
@noise:
    sta $400C
    iny
    lda (sfx_ptr),y
    sta $400E
    lda #3
@advance:
    clc
    adc sfx_ptr
    sta sfx_ptr
    bcc @done
    inc sfx_ptr+1
@done:
    rts
