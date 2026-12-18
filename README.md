# MathCraft — เครื่องคิดเลขคณิตศาสตร์เชิงสัญลักษณ์ (Clean Room Offline PWA)

แอปพลิเคชันเครื่องคิดเลขคณิตศาสตร์แบบ PWA ที่ทำงาน **ออฟไลน์ 100% ในเบราว์เซอร์** ไม่มีการส่งข้อมูลออกนอกเครื่อง (Zero backend / Zero cloud API / Zero external CDN)

## ความสามารถหลัก
- **Hybrid Offline Math Engine:**
  - **Tier 1 (`mathjs`):** คำนวณค่าตัวเลขสดทันทีระหว่างพิมพ์
  - **Tier 2 (`Pyodide + SymPy` ใน Web Worker):** แก้สมการเชิงสัญลักษณ์ อนุพันธ์ อินทิกรัล ลิมิต ระบบสมการ และเมทริกซ์ครบถ้วน
- **ครบทั้ง 6 หมวดคณิตศาสตร์:** เลขคณิต/เศษส่วน/ราก, พีชคณิต/ระบบสมการ, ตรีโกณมิติ/ลอการิทึม (`DEG`/`RAD`), แคลคูลัส, กราฟ 2 มิติแบบ Interactive, เมทริกซ์และเวกเตอร์
- **วิธีทำทีละขั้นภาษาไทย + โหมดอธิบายละเอียด:** สลับเปิด/ปิดกฎและสูตรที่ใช้ได้ พร้อมรองรับหลายวิธีทำ (เช่น แยกตัวประกอบ, ใช้สูตรกำลังสอง, กำลังสองสมบูรณ์)
- **WYSIWYG 2D Input (MathLive) + แป้นพิมพ์ 4 แท็บ:** พื้นฐาน, ฟังก์ชัน, แคลคูลัส, เมทริกซ์ (พร้อมตัวสร้างเมทริกซ์ N×M)
- **ประวัติ & บุ๊กมาร์ก + ส่งออก:** เก็บในเครื่อง (`localStorage`), คัดลอก LaTeX / ข้อความธรรมดา / บันทึกวิธีทำเป็น PNG

## การติดตั้งและรันในเครื่อง

```powershell
# 1. ติดตั้งแพ็กเกจ Node
npm install

# 2. เตรียมไฟล์ Pyodide, SymPy/mpmath wheels และฟอนต์ MathLive แบบออฟไลน์
npm run setup:assets

# 3. รันโหมดพัฒนา (Dev Server)
npm run dev
```

## การทดสอบและ Build PWA

```powershell
# ทดสอบ TypeScript/JS (Vitest)
npm test

# ทดสอบ Python SymPy Solver ครบทั้ง 6 หมวด
$env:PYTHONPATH=".pylibs"; python -m unittest discover -s tests -v

# ตรวจสอบ TypeScript และ Build Production PWA
npx tsc --noEmit
npm run build
npm run preview
```
