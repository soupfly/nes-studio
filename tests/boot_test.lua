-- FCEUX boot test: fceux --loadlua tests/boot_test.lua projects/demo/build/game.nes
-- Checks that NMIs run (frame counter at $00 advances) and that holding Right
-- moves the player ($05 = x). Writes a screenshot and a result file, then exits.
local out = os.getenv("BOOT_TEST_OUT") or "boot_test"

for _ = 1, 30 do emu.frameadvance() end
local frames0 = memory.readbyte(0x00)
local x0 = memory.readbyte(0x05)
for _ = 1, 30 do
  joypad.set(1, { right = true })
  emu.frameadvance()
end
local frames1 = memory.readbyte(0x00)
local x1 = memory.readbyte(0x05)
gui.savescreenshotas(out .. ".png")
emu.frameadvance()

local ok = (frames1 ~= frames0) and (x1 > x0)
local f = io.open(out .. ".txt", "w")
f:write(string.format("%s nmi %d->%d player_x %d->%d\n",
  ok and "PASS" or "FAIL", frames0, frames1, x0, x1))
f:close()
emu.exit()
