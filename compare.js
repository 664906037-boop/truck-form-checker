// api/compare.js
// Serverless function ที่รันบน Vercel — เก็บ API key ไว้ฝั่งเซิร์ฟเวอร์ ไม่ให้หลุดไปฝั่ง browser

module.exports = async (req, res) => {
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }

  const { file1, file2 } = req.body || {};
  if (!file1 || !file2 || !file1.data || !file2.data) {
    res.status(400).json({ error: 'ต้องส่งข้อมูลไฟล์ทั้ง 2 ไฟล์ (file1, file2)' });
    return;
  }

  if (!process.env.ANTHROPIC_API_KEY) {
    res.status(500).json({ error: 'ยังไม่ได้ตั้งค่า ANTHROPIC_API_KEY บน Vercel (ดูขั้นตอนในคู่มือ)' });
    return;
  }

  const buildBlock = (f) => {
    if (f.isPdf) {
      return { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: f.data } };
    }
    return { type: 'image', source: { type: 'base64', media_type: f.mediaType || 'image/jpeg', data: f.data } };
  };

  const promptText = `คุณคือผู้ช่วยอ่านข้อมูลจากเอกสารใบควบคุมรถขนส่งตู้คอนเทนเนอร์
เอกสารแนบมี 2 ไฟล์: "เอกสารที่ 1" และ "เอกสารที่ 2"
ให้อ่านและดึงข้อมูล 3 หัวข้อนี้จากแต่ละเอกสาร: CONTAINER NUMBER, SEAL NO, BOOKING

กติกา:
- ถ้าหาไม่เจอหรืออ่านไม่ออก ให้ใส่ค่าว่าง ""
- ตอบกลับเป็น JSON เท่านั้น ห้ามมีข้อความอื่น ห้ามมี markdown code fence
- รูปแบบ JSON ที่ต้องการเป๊ะๆ:
{"file1":{"CONTAINER_NUMBER":"","SEAL_NO":"","BOOKING":""},"file2":{"CONTAINER_NUMBER":"","SEAL_NO":"","BOOKING":""}}`;

  const content = [
    { type: 'text', text: 'เอกสารที่ 1:' },
    buildBlock(file1),
    { type: 'text', text: 'เอกสารที่ 2:' },
    buildBlock(file2),
    { type: 'text', text: promptText }
  ];

  try {
    const apiRes = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': process.env.ANTHROPIC_API_KEY,
        'anthropic-version': '2023-06-01'
      },
      body: JSON.stringify({
        model: 'claude-sonnet-5',
        max_tokens: 1000,
        messages: [{ role: 'user', content }]
      })
    });

    if (!apiRes.ok) {
      const errText = await apiRes.text();
      res.status(apiRes.status).json({ error: 'Anthropic API error: ' + errText });
      return;
    }

    const data = await apiRes.json();
    const textBlock = (data.content || []).find((b) => b.type === 'text');
    if (!textBlock) {
      res.status(500).json({ error: 'ไม่ได้รับข้อความตอบกลับจาก AI' });
      return;
    }

    const clean = textBlock.text
      .trim()
      .replace(/^```json\s*/i, '')
      .replace(/^```\s*/, '')
      .replace(/```\s*$/, '');

    let parsed;
    try {
      parsed = JSON.parse(clean);
    } catch (e) {
      res.status(500).json({ error: 'อ่านผลลัพธ์จาก AI ไม่สำเร็จ ลองใหม่อีกครั้ง' });
      return;
    }

    res.status(200).json(parsed);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};
