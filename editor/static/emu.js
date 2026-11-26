// A small NES emulator for previewing NES Studio games, in the browser or in
// Node (for tests). It covers what those games use: the 6502 CPU (official
// opcodes), the PPU's background and 8x8/8x16 sprites with the 8-per-line
// limit, the controller, NROM (mapper 0) and UxROM (mapper 2) with CHR-ROM
// or CHR-RAM, and the APU registers (read back by the editor to make sound).
// It renders a whole frame at a time, which is right for games that only
// touch the PPU during vblank.
(function () {
"use strict";

const NES_PALETTE = [
  0x626262, 0x001fb2, 0x2404c8, 0x5200b2, 0x730076, 0x800024, 0x730b00, 0x522800,
  0x244400, 0x005700, 0x005c00, 0x005324, 0x003c76, 0x000000, 0x000000, 0x000000,
  0xababab, 0x0d57ff, 0x4b30ff, 0x8a13ff, 0xbc08d6, 0xd21269, 0xc72e00, 0x9d5400,
  0x607b00, 0x209800, 0x00a300, 0x009942, 0x007db4, 0x000000, 0x000000, 0x000000,
  0xffffff, 0x53aeff, 0x9085ff, 0xd365ff, 0xff57ff, 0xff5dcf, 0xff7757, 0xfa9e00,
  0xbdc700, 0x7ae700, 0x43f611, 0x26ef7e, 0x2cd5f6, 0x4e4e4e, 0x000000, 0x000000,
  0xffffff, 0xb6e1ff, 0xced1ff, 0xe9c3ff, 0xffbcff, 0xffbdf4, 0xffc6c3, 0xffd59a,
  0xe9e681, 0xcef481, 0xb6fb9a, 0xa9fac3, 0xa9f0f4, 0xb8b8b8, 0x000000, 0x000000,
];

const CPU_HZ = 1789773;
const CYCLES_PER_LINE = 341 / 3;
const NOISE_PERIODS = [4, 8, 16, 32, 64, 96, 128, 160, 202, 254, 380, 508, 762, 1016, 2034, 4068];

// Official 6502 opcodes: "hex name mode cycles"
const OPCODES = `
69 ADC imm 2|65 ADC zp 3|75 ADC zpx 4|6D ADC abs 4|7D ADC absx 4|79 ADC absy 4|61 ADC izx 6|71 ADC izy 5
29 AND imm 2|25 AND zp 3|35 AND zpx 4|2D AND abs 4|3D AND absx 4|39 AND absy 4|21 AND izx 6|31 AND izy 5
0A ASL acc 2|06 ASL zp 5|16 ASL zpx 6|0E ASL abs 6|1E ASL absx 7
90 BCC rel 2|B0 BCS rel 2|F0 BEQ rel 2|30 BMI rel 2|D0 BNE rel 2|10 BPL rel 2|50 BVC rel 2|70 BVS rel 2
24 BIT zp 3|2C BIT abs 4|00 BRK imp 7|18 CLC imp 2|D8 CLD imp 2|58 CLI imp 2|B8 CLV imp 2
C9 CMP imm 2|C5 CMP zp 3|D5 CMP zpx 4|CD CMP abs 4|DD CMP absx 4|D9 CMP absy 4|C1 CMP izx 6|D1 CMP izy 5
E0 CPX imm 2|E4 CPX zp 3|EC CPX abs 4|C0 CPY imm 2|C4 CPY zp 3|CC CPY abs 4
C6 DEC zp 5|D6 DEC zpx 6|CE DEC abs 6|DE DEC absx 7|CA DEX imp 2|88 DEY imp 2
49 EOR imm 2|45 EOR zp 3|55 EOR zpx 4|4D EOR abs 4|5D EOR absx 4|59 EOR absy 4|41 EOR izx 6|51 EOR izy 5
E6 INC zp 5|F6 INC zpx 6|EE INC abs 6|FE INC absx 7|E8 INX imp 2|C8 INY imp 2
4C JMP abs 3|6C JMP ind 5|20 JSR abs 6
A9 LDA imm 2|A5 LDA zp 3|B5 LDA zpx 4|AD LDA abs 4|BD LDA absx 4|B9 LDA absy 4|A1 LDA izx 6|B1 LDA izy 5
A2 LDX imm 2|A6 LDX zp 3|B6 LDX zpy 4|AE LDX abs 4|BE LDX absy 4
A0 LDY imm 2|A4 LDY zp 3|B4 LDY zpx 4|AC LDY abs 4|BC LDY absx 4
4A LSR acc 2|46 LSR zp 5|56 LSR zpx 6|4E LSR abs 6|5E LSR absx 7|EA NOP imp 2
09 ORA imm 2|05 ORA zp 3|15 ORA zpx 4|0D ORA abs 4|1D ORA absx 4|19 ORA absy 4|01 ORA izx 6|11 ORA izy 5
48 PHA imp 3|08 PHP imp 3|68 PLA imp 4|28 PLP imp 4
2A ROL acc 2|26 ROL zp 5|36 ROL zpx 6|2E ROL abs 6|3E ROL absx 7
6A ROR acc 2|66 ROR zp 5|76 ROR zpx 6|6E ROR abs 6|7E ROR absx 7
40 RTI imp 6|60 RTS imp 6
E9 SBC imm 2|E5 SBC zp 3|F5 SBC zpx 4|ED SBC abs 4|FD SBC absx 4|F9 SBC absy 4|E1 SBC izx 6|F1 SBC izy 5
38 SEC imp 2|F8 SED imp 2|78 SEI imp 2
85 STA zp 3|95 STA zpx 4|8D STA abs 4|9D STA absx 5|99 STA absy 5|81 STA izx 6|91 STA izy 6
86 STX zp 3|96 STX zpy 4|8E STX abs 4|84 STY zp 3|94 STY zpx 4|8C STY abs 4
AA TAX imp 2|A8 TAY imp 2|BA TSX imp 2|8A TXA imp 2|9A TXS imp 2|98 TYA imp 2`;

const OPS = new Array(256).fill(null);
for (const entry of OPCODES.trim().split(/[|\n]/)) {
  const [hex, name, mode, cycles] = entry.trim().split(" ");
  OPS[parseInt(hex, 16)] = { name, mode, cycles: +cycles };
}

const C = 1, Z = 2, I = 4, D = 8, B = 16, U = 32, V = 64, N = 128;

class NES {
  constructor(rom) {
    const bytes = rom instanceof Uint8Array ? rom : new Uint8Array(rom);
    if (bytes[0] !== 0x4E || bytes[1] !== 0x45 || bytes[2] !== 0x53 || bytes[3] !== 0x1A)
      throw new Error("not an iNES ROM");
    const prgBanks = bytes[4], chrBanks = bytes[5];
    this.mapper = (bytes[6] >> 4) | (bytes[7] & 0xF0);
    if (this.mapper !== 0 && this.mapper !== 2)
      throw new Error(`mapper ${this.mapper} isn't supported (NROM and UxROM are)`);
    this.vertical = (bytes[6] & 1) === 1;
    const start = 16 + ((bytes[6] & 4) ? 512 : 0);
    this.prg = bytes.slice(start, start + prgBanks * 0x4000);
    this.prgBanks = prgBanks;
    this.chrRam = chrBanks === 0;
    this.chr = this.chrRam ? new Uint8Array(0x2000)
      : bytes.slice(start + prgBanks * 0x4000, start + prgBanks * 0x4000 + 0x2000);
    this.ram = new Uint8Array(0x800);
    this.vram = new Uint8Array(0x800);
    this.palette = new Uint8Array(32);
    this.oam = new Uint8Array(256);
    this.frameBuffer = new Uint8ClampedArray(256 * 240 * 4);
    this.buttons = 0;            // bit 0 A, 1 B, 2 Select, 3 Start, 4 Up, 5 Down, 6 Left, 7 Right
    this.apu = new Uint8Array(0x18);
    this.reset();
  }

  reset() {
    this.a = this.x = this.y = 0;
    this.s = 0xFD;
    this.p = I | U;
    this.bank = 0;
    this.ctrl = this.mask = this.status = this.oamAddr = 0;
    this.v = this.t = this.fineX = this.w = 0;
    this.readBuffer = 0;
    this.nmiPending = false;
    this.strobe = 0;
    this.shift = 0;
    this.budget = 0;
    this.frame = 0;
    this.apuEnabled = 0;
    this.triReload = 0;
    this.pc = this.read16(0xFFFC);
  }

  // ------------------------------------------------------------ memory

  read(addr) {
    if (addr < 0x2000) return this.ram[addr & 0x7FF];
    if (addr < 0x4000) return this.ppuRegRead(addr & 7);
    if (addr === 0x4016) {
      if (this.strobe) return (this.buttons & 1) | 0x40;
      const bit = this.shift & 1;
      this.shift = (this.shift >> 1) | 0x80;
      return bit | 0x40;
    }
    if (addr < 0x8000) return 0;
    if (this.mapper === 2) {
      if (addr < 0xC000) return this.prg[this.bank * 0x4000 + (addr - 0x8000)];
      return this.prg[(this.prgBanks - 1) * 0x4000 + (addr - 0xC000)];
    }
    return this.prg[(addr - 0x8000) % this.prg.length];
  }

  write(addr, val) {
    if (addr < 0x2000) { this.ram[addr & 0x7FF] = val; return; }
    if (addr < 0x4000) { this.ppuRegWrite(addr & 7, val); return; }
    if (addr === 0x4014) {                       // OAM DMA
      for (let i = 0; i < 256; i++) this.oam[(this.oamAddr + i) & 0xFF] = this.read((val << 8) | i);
      this.budget -= 513;
      return;
    }
    if (addr === 0x4016) {
      this.strobe = val & 1;
      if (this.strobe) this.shift = this.buttons;
      return;
    }
    if (addr < 0x4018) { this.apuWrite(addr, val); return; }
    if (addr >= 0x8000 && this.mapper === 2) this.bank = val % this.prgBanks;
  }

  read16(addr) { return this.read(addr) | (this.read((addr + 1) & 0xFFFF) << 8); }

  // ------------------------------------------------------------ PPU

  ntAddr(addr) {
    const a = addr & 0x0FFF, table = a >> 10;
    const page = this.vertical ? table & 1 : table >> 1;
    return (page << 10) | (a & 0x3FF);
  }

  palAddr(addr) {
    let i = addr & 0x1F;
    if (i >= 16 && (i & 3) === 0) i -= 16;
    return i;
  }

  ppuRead(addr) {
    addr &= 0x3FFF;
    if (addr < 0x2000) return this.chr[addr];
    if (addr < 0x3F00) return this.vram[this.ntAddr(addr)];
    return this.palette[this.palAddr(addr)];
  }

  ppuWrite(addr, val) {
    addr &= 0x3FFF;
    if (addr < 0x2000) { if (this.chrRam) this.chr[addr] = val; return; }
    if (addr < 0x3F00) { this.vram[this.ntAddr(addr)] = val; return; }
    this.palette[this.palAddr(addr)] = val & 0x3F;
  }

  ppuRegRead(reg) {
    if (reg === 2) {
      const r = this.status;
      this.status &= ~0x80;
      this.w = 0;
      return r;
    }
    if (reg === 4) return this.oam[this.oamAddr];
    if (reg === 7) {
      const addr = this.v & 0x3FFF;
      let r;
      if (addr < 0x3F00) { r = this.readBuffer; this.readBuffer = this.ppuRead(addr); }
      else { r = this.ppuRead(addr); this.readBuffer = this.ppuRead(addr - 0x1000); }
      this.v = (this.v + ((this.ctrl & 4) ? 32 : 1)) & 0x7FFF;
      return r;
    }
    return 0;
  }

  ppuRegWrite(reg, val) {
    switch (reg) {
      case 0: {
        const nmiWasOff = !(this.ctrl & 0x80);
        this.ctrl = val;
        this.t = (this.t & 0xF3FF) | ((val & 3) << 10);
        if (nmiWasOff && (val & 0x80) && (this.status & 0x80)) this.nmiPending = true;
        break;
      }
      case 1: this.mask = val; break;
      case 3: this.oamAddr = val; break;
      case 4: this.oam[this.oamAddr] = val; this.oamAddr = (this.oamAddr + 1) & 0xFF; break;
      case 5:
        if (!this.w) { this.t = (this.t & 0x7FE0) | (val >> 3); this.fineX = val & 7; }
        else this.t = (this.t & 0x0C1F) | ((val & 7) << 12) | ((val & 0xF8) << 2);
        this.w ^= 1;
        break;
      case 6:
        if (!this.w) this.t = (this.t & 0x00FF) | ((val & 0x3F) << 8);
        else { this.t = (this.t & 0x7F00) | val; this.v = this.t; }
        this.w ^= 1;
        break;
      case 7:
        this.ppuWrite(this.v, val);
        this.v = (this.v + ((this.ctrl & 4) ? 32 : 1)) & 0x7FFF;
        break;
    }
  }

  // Draw the whole picture from the PPU's current state.
  render() {
    const fb = this.frameBuffer;
    const bgOn = this.mask & 0x08, sprOn = this.mask & 0x10;
    const bgLeft = this.mask & 0x02, sprLeft = this.mask & 0x04;
    const opaque = new Uint8Array(256);             // BG pixel isn't colour 0
    const line = new Uint8Array(256);               // palette index per pixel
    const drawn = new Uint8Array(256);              // a sprite already drew here
    const t = this.t;
    const scrollX = ((t & 31) << 3) + this.fineX + ((t >> 10) & 1) * 256;
    const scrollY = (((t >> 5) & 31) << 3) + ((t >> 12) & 7) + ((t >> 11) & 1) * 240;
    const bgTable = (this.ctrl & 0x10) ? 0x1000 : 0;
    const tall = this.ctrl & 0x20;
    const sprTable = (this.ctrl & 0x08) ? 0x1000 : 0;
    const h = tall ? 16 : 8;

    for (let y = 0; y < 240; y++) {
      opaque.fill(0);
      line.fill(0);
      if (bgOn) {
        const sy = (y + scrollY) % 480;
        const tableY = sy >= 240 ? 2 : 0, py = sy % 240;
        const row = py >> 3, fy = py & 7;
        for (let x = 0; x < 256; x++) {
          if (x < 8 && !bgLeft) continue;
          const sx = (x + scrollX) & 511;
          const table = tableY + (sx >= 256 ? 1 : 0), px = sx & 255;
          const col = px >> 3;
          const base = 0x2000 + table * 0x400;
          const tile = this.ppuRead(base + row * 32 + col);
          const attr = this.ppuRead(base + 0x3C0 + (row >> 2) * 8 + (col >> 2));
          const pal = (attr >> (((row & 2) << 1) | (col & 2))) & 3;
          const addr = bgTable + tile * 16 + fy, bit = 7 - (px & 7);
          const v = ((this.chr[addr] >> bit) & 1) | (((this.chr[addr + 8] >> bit) & 1) << 1);
          if (v) { opaque[x] = 1; line[x] = pal * 4 + v; }
        }
      }
      if (sprOn) {
        let found = 0;
        drawn.fill(0);
        for (let i = 0; i < 64 && found < 8; i++) {
          const sy = this.oam[i * 4] + 1;
          if (y < sy || y >= sy + h) continue;
          found++;
          const tileNo = this.oam[i * 4 + 1], attr = this.oam[i * 4 + 2], sx = this.oam[i * 4 + 3];
          let ry = y - sy;
          if (attr & 0x80) ry = h - 1 - ry;
          let addr;
          if (tall) addr = ((tileNo & 1) * 0x1000) + ((tileNo & 0xFE) + (ry >> 3)) * 16 + (ry & 7);
          else addr = sprTable + tileNo * 16 + ry;
          for (let col = 0; col < 8; col++) {
            const x = sx + col;
            if (x > 255 || drawn[x] || (x < 8 && !sprLeft)) continue;
            const bit = (attr & 0x40) ? col : 7 - col;
            const v = ((this.chr[addr] >> bit) & 1) | (((this.chr[addr + 8] >> bit) & 1) << 1);
            if (!v) continue;
            drawn[x] = 1;                                 // lower OAM index wins
            if ((attr & 0x20) && opaque[x]) continue;     // behind the background
            line[x] = 16 + (attr & 3) * 4 + v;
          }
        }
      }
      for (let x = 0; x < 256; x++) {
        const c = NES_PALETTE[this.palette[this.palAddr(line[x])] & 0x3F];
        const o = (y * 256 + x) * 4;
        fb[o] = c >> 16; fb[o + 1] = (c >> 8) & 255; fb[o + 2] = c & 255; fb[o + 3] = 255;
      }
    }
  }

  // ------------------------------------------------------------ APU (state only)

  apuWrite(addr, val) {
    this.apu[addr - 0x4000] = val;
    if (addr === 0x4015) this.apuEnabled = val & 0x0F;
    if (addr === 0x400B) this.triReload = this.apu[8] & 0x7F;
  }

  // What each channel is playing now, for the editor's sound.
  audioState() {
    const r = this.apu, out = [];
    for (let n = 0; n < 2; n++) {
      const o = n * 4, timer = r[o + 2] | ((r[o + 3] & 7) << 8);
      const vol = r[o] & 15;
      const on = (this.apuEnabled >> n) & 1 && timer >= 8 && vol > 0;
      out.push({ freq: CPU_HZ / (16 * (timer + 1)), volume: on ? vol / 15 : 0, duty: r[o] >> 6 });
    }
    const triTimer = r[0xA] | ((r[0xB] & 7) << 8);
    const triOn = (this.apuEnabled & 4) && this.triReload > 0 && triTimer >= 2;
    out.push({ freq: CPU_HZ / (32 * (triTimer + 1)), volume: triOn ? 1 : 0 });
    const nVol = r[0xC] & 15;
    out.push({ rate: CPU_HZ / NOISE_PERIODS[r[0xE] & 15], volume: (this.apuEnabled & 8) ? nVol / 15 : 0 });
    return out;
  }

  // ------------------------------------------------------------ CPU

  push(v) { this.write(0x100 | this.s, v); this.s = (this.s - 1) & 0xFF; }
  pull() { this.s = (this.s + 1) & 0xFF; return this.read(0x100 | this.s); }
  setZN(v) { this.p = (this.p & ~(Z | N)) | (v ? 0 : Z) | (v & N); return v; }

  interrupt(vector, brk) {
    this.push(this.pc >> 8);
    this.push(this.pc & 0xFF);
    this.push((this.p | U | (brk ? B : 0)) & ~(brk ? 0 : B));
    this.p |= I;
    this.pc = this.read16(vector);
  }

  address(mode) {
    let a;
    switch (mode) {
      case "imm": return this.pc++;
      case "zp": return this.read(this.pc++);
      case "zpx": return (this.read(this.pc++) + this.x) & 0xFF;
      case "zpy": return (this.read(this.pc++) + this.y) & 0xFF;
      case "abs": a = this.read16(this.pc); this.pc += 2; return a;
      case "absx": a = this.read16(this.pc); this.pc += 2; return (a + this.x) & 0xFFFF;
      case "absy": a = this.read16(this.pc); this.pc += 2; return (a + this.y) & 0xFFFF;
      case "ind": {
        const ptr = this.read16(this.pc);
        this.pc += 2;
        return this.read(ptr) | (this.read((ptr & 0xFF00) | ((ptr + 1) & 0xFF)) << 8);
      }
      case "izx": {
        const zp = (this.read(this.pc++) + this.x) & 0xFF;
        return this.read(zp) | (this.read((zp + 1) & 0xFF) << 8);
      }
      case "izy": {
        const zp = this.read(this.pc++);
        return ((this.read(zp) | (this.read((zp + 1) & 0xFF) << 8)) + this.y) & 0xFFFF;
      }
      case "rel": {
        const off = this.read(this.pc++);
        return (this.pc + (off < 128 ? off : off - 256)) & 0xFFFF;
      }
      default: return -1;
    }
  }

  adc(m) {
    const sum = this.a + m + (this.p & C);
    this.p = (this.p & ~(C | V)) | (sum > 0xFF ? C : 0) | ((~(this.a ^ m) & (this.a ^ sum) & 0x80) ? V : 0);
    this.a = this.setZN(sum & 0xFF);
  }

  compare(reg, m) {
    const r = reg - m;
    this.p = (this.p & ~C) | (r >= 0 ? C : 0);
    this.setZN(r & 0xFF);
  }

  // read-modify-write helper for shifts and INC/DEC
  rmw(mode, addr, fn) {
    if (mode === "acc") { this.a = fn(this.a); return; }
    this.write(addr, fn(this.read(addr)));
  }

  branch(cond, target) {
    if (!cond) return 0;
    const extra = ((this.pc & 0xFF00) !== (target & 0xFF00)) ? 2 : 1;
    this.pc = target;
    return extra;
  }

  step() {
    if (this.nmiPending) {
      this.nmiPending = false;
      this.interrupt(0xFFFA, false);
      return 7;
    }
    const op = OPS[this.read(this.pc)];
    this.pc = (this.pc + 1) & 0xFFFF;
    if (!op) return 2;                               // unofficial opcode: skip it
    const addr = this.address(op.mode);
    let extra = 0;
    const p = this.p;
    switch (op.name) {
      case "ADC": this.adc(this.read(addr)); break;
      case "SBC": this.adc(this.read(addr) ^ 0xFF); break;
      case "AND": this.a = this.setZN(this.a & this.read(addr)); break;
      case "ORA": this.a = this.setZN(this.a | this.read(addr)); break;
      case "EOR": this.a = this.setZN(this.a ^ this.read(addr)); break;
      case "ASL": this.rmw(op.mode, addr, (v) => { this.p = (this.p & ~C) | (v >> 7); return this.setZN((v << 1) & 0xFF); }); break;
      case "LSR": this.rmw(op.mode, addr, (v) => { this.p = (this.p & ~C) | (v & 1); return this.setZN(v >> 1); }); break;
      case "ROL": this.rmw(op.mode, addr, (v) => { const c = p & C; this.p = (this.p & ~C) | (v >> 7); return this.setZN(((v << 1) | c) & 0xFF); }); break;
      case "ROR": this.rmw(op.mode, addr, (v) => { const c = p & C; this.p = (this.p & ~C) | (v & 1); return this.setZN((v >> 1) | (c << 7)); }); break;
      case "INC": this.rmw(op.mode, addr, (v) => this.setZN((v + 1) & 0xFF)); break;
      case "DEC": this.rmw(op.mode, addr, (v) => this.setZN((v - 1) & 0xFF)); break;
      case "BIT": {
        const m = this.read(addr);
        this.p = (this.p & ~(Z | V | N)) | ((this.a & m) ? 0 : Z) | (m & (V | N));
        break;
      }
      case "BCC": extra = this.branch(!(p & C), addr); break;
      case "BCS": extra = this.branch(p & C, addr); break;
      case "BEQ": extra = this.branch(p & Z, addr); break;
      case "BNE": extra = this.branch(!(p & Z), addr); break;
      case "BMI": extra = this.branch(p & N, addr); break;
      case "BPL": extra = this.branch(!(p & N), addr); break;
      case "BVC": extra = this.branch(!(p & V), addr); break;
      case "BVS": extra = this.branch(p & V, addr); break;
      case "BRK": this.pc = (this.pc + 1) & 0xFFFF; this.interrupt(0xFFFE, true); break;
      case "CLC": this.p &= ~C; break;
      case "CLD": this.p &= ~D; break;
      case "CLI": this.p &= ~I; break;
      case "CLV": this.p &= ~V; break;
      case "SEC": this.p |= C; break;
      case "SED": this.p |= D; break;
      case "SEI": this.p |= I; break;
      case "CMP": this.compare(this.a, this.read(addr)); break;
      case "CPX": this.compare(this.x, this.read(addr)); break;
      case "CPY": this.compare(this.y, this.read(addr)); break;
      case "DEX": this.x = this.setZN((this.x - 1) & 0xFF); break;
      case "DEY": this.y = this.setZN((this.y - 1) & 0xFF); break;
      case "INX": this.x = this.setZN((this.x + 1) & 0xFF); break;
      case "INY": this.y = this.setZN((this.y + 1) & 0xFF); break;
      case "JMP": this.pc = addr; break;
      case "JSR": {
        const ret = (this.pc - 1) & 0xFFFF;
        this.push(ret >> 8);
        this.push(ret & 0xFF);
        this.pc = addr;
        break;
      }
      case "RTS": this.pc = ((this.pull() | (this.pull() << 8)) + 1) & 0xFFFF; break;
      case "RTI":
        this.p = (this.pull() & ~B) | U;
        this.pc = this.pull() | (this.pull() << 8);
        break;
      case "LDA": this.a = this.setZN(this.read(addr)); break;
      case "LDX": this.x = this.setZN(this.read(addr)); break;
      case "LDY": this.y = this.setZN(this.read(addr)); break;
      case "STA": this.write(addr, this.a); break;
      case "STX": this.write(addr, this.x); break;
      case "STY": this.write(addr, this.y); break;
      case "NOP": break;
      case "PHA": this.push(this.a); break;
      case "PHP": this.push(this.p | B | U); break;
      case "PLA": this.a = this.setZN(this.pull()); break;
      case "PLP": this.p = (this.pull() & ~B) | U; break;
      case "TAX": this.x = this.setZN(this.a); break;
      case "TAY": this.y = this.setZN(this.a); break;
      case "TSX": this.x = this.setZN(this.s); break;
      case "TXA": this.a = this.setZN(this.x); break;
      case "TXS": this.s = this.x; break;
      case "TYA": this.a = this.setZN(this.y); break;
    }
    return op.cycles + extra;
  }

  run(cycles) {
    this.budget += cycles;
    while (this.budget > 0) this.budget -= this.step();
  }

  // One frame: the picture is drawn from the state left by the last vblank,
  // then the visible lines run, then vblank (and the NMI).
  runFrame() {
    this.status &= ~0xE0;
    this.render();
    this.run(CYCLES_PER_LINE * 242);
    this.status |= 0x80;
    if (this.ctrl & 0x80) this.nmiPending = true;
    this.run(CYCLES_PER_LINE * 20);
    this.frame++;
  }

  // set buttons from names: {A, B, select, start, up, down, left, right}
  setButtons(b) {
    this.buttons = (b.A ? 1 : 0) | (b.B ? 2 : 0) | (b.select ? 4 : 0) | (b.start ? 8 : 0) |
      (b.up ? 16 : 0) | (b.down ? 32 : 0) | (b.left ? 64 : 0) | (b.right ? 128 : 0);
  }
}

if (typeof module !== "undefined") module.exports = { NES, NES_PALETTE };
else window.NES = NES;
})();
