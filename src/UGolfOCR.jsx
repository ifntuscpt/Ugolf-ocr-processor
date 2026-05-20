import { useState, useCallback, useRef } from "react";

const PRICE_MAP = { "100K": 100000, "200K": 200000, "300K": 300000 };
const FIELDS_TO_SCORE = ["nama", "jam", "no_kupon", "harga_kupon", "on_green", "tee_box"];

const SYSTEM_PROMPT = `Kamu adalah OCR processor untuk form lapangan UGolf "FORM ON GREEN - UGOLF 2026".

Dari foto form ini, extract data berikut dalam format JSON SAJA (tanpa markdown, tanpa backtick, tanpa penjelasan):

{
  "header": {
    "tanggal": "DD/MM/YYYY",
    "lapangan": "nama lapangan dan hole",
    "mitra_t": "nama mitra T",
    "mitra_g": "nama mitra G",
    "confidence": { "tanggal": 0-100, "lapangan": 0-100, "mitra_t": 0-100, "mitra_g": 0-100 }
  },
  "players": [
    {
      "no": 1, "nama": "nama pemain", "jam": "HH:MM", "no_kupon": "nomor kupon",
      "harga_kupon": "100K atau 200K atau 300K", "on_green": true/false,
      "tee_box": "B atau P atau M", "out": true/false,
      "confidence": { "nama": 0-100, "jam": 0-100, "no_kupon": 0-100, "harga_kupon": 0-100, "on_green": 0-100, "tee_box": 0-100 }
    }
  ],
  "summary_manual": {
    "total_player": angka, "total_on": angka, "player_biru": angka, "player_putih": angka,
    "total_revenue": angka, "total_on_cost": angka, "total_meals": angka, "modal_cash": angka
  },
  "image_quality": {
    "overall": 0-100,
    "issues": ["deskripsi masalah jika ada"]
  }
}

ATURAN CONFIDENCE:
- Setiap field HARUS punya confidence score 0-100
- 100 = sangat yakin, 80-99 = cukup yakin, 50-79 = ragu, 0-49 = hampir tidak terbaca
- Jika null, confidence = 0

ATURAN DATA:
- Hanya isi players yang ada datanya (baris kosong skip)
- Centang di kolom 100K/200K/300K → tentukan kolom mana
- Centang di ON GREEN / DR GREEN → on_green = true
- Centang di TIDAK ON/OUT → out = true
- Tee box: P=Putih, B=Biru, M=Merah
- Jika ✓2 di ON GREEN, tetap on_green = true
- Revenue = hanya harga kupon, BUKAN dikali ON
- Angka summary dalam Rupiah penuh (misal 3.100.000)
- HANYA output JSON`;

function calcPlayers(players) {
  let tp = 0, to = 0, tB = 0, tP = 0, tM = 0, rev = 0;
  players.forEach(p => {
    if (!p.harga_kupon) return;
    tp++; rev += PRICE_MAP[p.harga_kupon] || 0;
    if (p.on_green) to++;
    if (p.tee_box === "B") tB++; else if (p.tee_box === "P") tP++; else if (p.tee_box === "M") tM++;
  });
  return { totalPlayer: tp, totalOn: to, teeB: tB, teeP: tP, teeM: tM, totalRevenue: rev };
}

function calcAccuracy(result) {
  if (!result?.players?.length) return { overall: 0, fieldBreakdown: {}, lowConf: [], imgQuality: null, imgIssues: [] };
  const hConf = result.header?.confidence || {};
  const hVals = Object.values(hConf).filter(v => typeof v === "number");
  let all = [...hVals], ft = {}, fc = {}, low = [];
  FIELDS_TO_SCORE.forEach(f => { ft[f] = 0; fc[f] = 0; });
  result.players.forEach((p, i) => {
    const c = p.confidence || {};
    FIELDS_TO_SCORE.forEach(f => {
      const s = typeof c[f] === "number" ? c[f] : 0;
      all.push(s); ft[f] += s; fc[f]++;
      if (s < 80) low.push({ row: i + 1, nama: p.nama || "#" + (i + 1), field: f, score: s, value: p[f] });
    });
  });
  const fb = {};
  FIELDS_TO_SCORE.forEach(f => { fb[f] = fc[f] ? Math.round(ft[f] / fc[f] * 10) / 10 : 0; });
  return {
    overall: all.length ? Math.round(all.reduce((a, b) => a + b, 0) / all.length * 10) / 10 : 0,
    fieldBreakdown: fb, lowConf: low.sort((a, b) => a.score - b.score),
    imgQuality: result.image_quality?.overall || null,
    imgIssues: result.image_quality?.issues || [],
  };
}

function formatRp(n) { return n == null ? "-" : "Rp " + Number(n).toLocaleString("id-ID"); }

function AccuracyCard({ acc }) {
  const [open, setOpen] = useState(false);
  const pct = acc.overall;
  const passed = pct >= 95;
  const color = passed ? "#2e7d32" : pct >= 80 ? "#e65100" : "#c62828";
  const bg = passed ? "#f0f7f2" : pct >= 80 ? "#fffaf5" : "#fef5f5";
  const label = passed ? "LAYAK PAKAI" : pct >= 80 ? "PERLU REVIEW" : "TIDAK LAYAK";
  const icon = passed ? "✓" : pct >= 80 ? "⚠" : "✗";

  return (
    <div style={{ background: bg, border: `1px solid ${color}22`, borderRadius: 10, marginBottom: 12, overflow: "hidden" }}>
      {/* Collapsed: small card */}
      <div onClick={() => setOpen(!open)} style={{ display: "flex", alignItems: "center", gap: 12, padding: "10px 14px", cursor: "pointer" }}>
        {/* Mini gauge */}
        <div style={{ position: "relative", width: 44, height: 44, flexShrink: 0 }}>
          <svg width="44" height="44" style={{ transform: "rotate(-90deg)" }}>
            <circle cx="22" cy="22" r="18" fill="none" stroke="#e0e0e0" strokeWidth="4" />
            <circle cx="22" cy="22" r="18" fill="none" stroke={color} strokeWidth="4"
              strokeDasharray={2 * Math.PI * 18} strokeDashoffset={2 * Math.PI * 18 * (1 - pct / 100)}
              strokeLinecap="round" style={{ transition: "stroke-dashoffset 0.8s ease" }} />
          </svg>
          <div style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, display: "flex", alignItems: "center", justifyContent: "center" }}>
            <span style={{ fontSize: 11, fontWeight: 700, color }}>{pct.toFixed(0)}%</span>
          </div>
        </div>
        <div style={{ flex: 1 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
            <span style={{ fontSize: 14, fontWeight: 600, color }}>{icon} {label}</span>
            <span style={{ fontSize: 11, color: "#999" }}>— Akurasi OCR {pct.toFixed(1)}%</span>
          </div>
          <div style={{ fontSize: 11, color: "#888", marginTop: 2 }}>
            {acc.imgIssues.length > 0 ? acc.imgIssues.slice(0, 2).join(" · ") : "Klik untuk lihat detail"}
            {acc.lowConf.length > 0 && ` · ${acc.lowConf.length} field ragu`}
          </div>
        </div>
        <svg width="16" height="16" viewBox="0 0 16 16" style={{ transform: open ? "rotate(180deg)" : "rotate(0)", transition: "transform 0.2s", flexShrink: 0 }}>
          <path d="M4 6L8 10L12 6" stroke="#999" strokeWidth="1.5" fill="none" strokeLinecap="round" />
        </svg>
      </div>

      {/* Expanded: full detail */}
      {open && (
        <div style={{ padding: "0 14px 14px", borderTop: `1px solid ${color}15` }}>
          {/* Image quality */}
          <div style={{ marginTop: 10 }}>
            <div style={S.secLabel}>Kualitas foto</div>
            {acc.imgQuality != null && <BarField label="Image" value={acc.imgQuality} />}
            {acc.imgIssues.length > 0 && (
              <div style={{ marginTop: 4, display: "flex", flexWrap: "wrap", gap: 4 }}>
                {acc.imgIssues.map((s, i) => <span key={i} style={S.pill}>{s}</span>)}
              </div>
            )}
          </div>

          {/* Field breakdown */}
          <div style={{ marginTop: 10 }}>
            <div style={S.secLabel}>Akurasi per field</div>
            <div style={{ display: "flex", flexDirection: "column", gap: 3 }}>
              {[["Nama", "nama"], ["Jam", "jam"], ["No. Kupon", "no_kupon"], ["Harga", "harga_kupon"], ["ON Green", "on_green"], ["Tee Box", "tee_box"]].map(([l, k]) => (
                <BarField key={k} label={l} value={acc.fieldBreakdown[k] || 0} />
              ))}
            </div>
          </div>

          {/* Low confidence list */}
          {acc.lowConf.length > 0 && (
            <div style={{ marginTop: 10, padding: "8px 10px", background: "#fff8e1", borderRadius: 6, border: "1px solid #ffe082" }}>
              <div style={{ fontSize: 11, fontWeight: 600, color: "#e65100", marginBottom: 4 }}>
                ⚠ {acc.lowConf.length} field confidence &lt;80%
              </div>
              {acc.lowConf.slice(0, 8).map((lc, i) => (
                <div key={i} style={{ fontSize: 10, display: "flex", gap: 6, alignItems: "center", marginBottom: 2 }}>
                  <span style={{ color: "#999", width: 50 }}>Baris {lc.row}</span>
                  <span style={{ fontWeight: 500, width: 65 }}>{lc.field}</span>
                  <span style={{ color: "#888", flex: 1 }}>"{lc.value ?? "null"}"</span>
                  <span style={{ fontWeight: 600, fontSize: 9, padding: "1px 5px", borderRadius: 3, background: lc.score < 50 ? "#ffebee" : "#fff3e0", color: lc.score < 50 ? "#c62828" : "#e65100" }}>{lc.score}%</span>
                </div>
              ))}
              {acc.lowConf.length > 8 && <span style={{ fontSize: 9, color: "#999" }}>+{acc.lowConf.length - 8} lainnya</span>}
            </div>
          )}

          {/* Recommendations if not passed */}
          {!passed && (
            <div style={{ marginTop: 10, padding: "8px 10px", background: "#f3f8ff", borderRadius: 6, border: "1px solid #bbdefb", fontSize: 11, color: "#555", lineHeight: 1.6, whiteSpace: "pre-line" }}>
              <span style={{ fontWeight: 600, fontSize: 12 }}>Rekomendasi:</span>{"\n"}
              {acc.imgQuality != null && acc.imgQuality < 80 ? "• Foto ulang dengan pencahayaan lebih baik\n" : ""}
              {acc.imgIssues.some(i => /blur|buram/i.test(i)) ? "• Pastikan kamera fokus\n" : ""}
              {acc.imgIssues.some(i => /miring|skew/i.test(i)) ? "• Posisikan kamera tegak lurus\n" : ""}
              {acc.imgIssues.some(i => /gelap|dark/i.test(i)) ? "• Tambahkan pencahayaan\n" : ""}
              {acc.fieldBreakdown.harga_kupon < 90 ? "• Centang harga ambigu — gunakan form bubble V3\n" : ""}
              {acc.fieldBreakdown.tee_box < 90 ? "• Tee box sulit dibaca — gunakan form bubble V3\n" : ""}
              • Gunakan template Form V3 untuk akurasi optimal
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function BarField({ label, value }) {
  const color = value >= 95 ? "#2e7d32" : value >= 80 ? "#e65100" : "#c62828";
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 11 }}>
      <span style={{ width: 65, color: "#666", textAlign: "right", flexShrink: 0 }}>{label}</span>
      <div style={{ flex: 1, height: 6, background: "#e8e8e8", borderRadius: 3, overflow: "hidden" }}>
        <div style={{ width: value + "%", height: "100%", background: color, borderRadius: 3, transition: "width 0.8s ease" }} />
      </div>
      <span style={{ width: 36, fontSize: 10, fontWeight: 600, color, textAlign: "right" }}>{value}%</span>
    </div>
  );
}

function StatusBadge({ match }) {
  if (match === null) return <span style={S.badgeWarn}>⚠ N/A</span>;
  if (match) return <span style={S.badgeOk}>✓ cocok</span>;
  return <span style={S.badgeErr}>✗ selisih</span>;
}

function ConfDot({ score }) {
  if (score == null) return null;
  const c = score >= 95 ? "#2e7d32" : score >= 80 ? "#e65100" : "#c62828";
  return <span title={score + "%"} style={{ display: "inline-block", width: 5, height: 5, borderRadius: "50%", background: c, marginLeft: 2, verticalAlign: "middle" }} />;
}

function PlayerRow({ p, idx }) {
  const rev = PRICE_MAP[p.harga_kupon] || 0;
  const c = p.confidence || {};
  const lowConf = FIELDS_TO_SCORE.some(f => (c[f] || 0) < 80);
  return (
    <tr style={!p.harga_kupon ? { background: "#fff8e1" } : lowConf ? { background: "#fffbf5" } : {}}>
      <td style={S.td}>{p.no || idx + 1}</td>
      <td style={{ ...S.td, textAlign: "left" }}>{p.nama || "-"}<ConfDot score={c.nama} /></td>
      <td style={S.td}>{p.jam || "-"}<ConfDot score={c.jam} /></td>
      <td style={S.td}>{p.no_kupon || "-"}<ConfDot score={c.no_kupon} /></td>
      <td style={S.td}><span style={p.harga_kupon === "100K" ? S.pSel : S.pNot}>100K</span></td>
      <td style={S.td}><span style={p.harga_kupon === "200K" ? S.pSel : S.pNot}>200K</span></td>
      <td style={S.td}><span style={p.harga_kupon === "300K" ? S.pSel : S.pNot}>300K</span><ConfDot score={c.harga_kupon} /></td>
      <td style={S.td}><span style={p.on_green ? S.onY : S.onN}>{p.on_green ? "ON" : "-"}</span><ConfDot score={c.on_green} /></td>
      <td style={S.td}><span style={p.tee_box ? S.teeB : {}}>{p.tee_box || "-"}</span><ConfDot score={c.tee_box} /></td>
      <td style={{ ...S.td, textAlign: "right", fontWeight: 500, fontVariantNumeric: "tabular-nums" }}>{formatRp(rev)}</td>
    </tr>
  );
}

export default function UGolfOCR() {
  const [image, setImage] = useState(null);
  const [imageData, setImageData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [loadingMsg, setLoadingMsg] = useState("");
  const [result, setResult] = useState(null);
  const [error, setError] = useState(null);
  const [apiKey, setApiKey] = useState(() => {
    try { return localStorage.getItem("ugolf_gemini_key") || ""; } catch { return ""; }
  });
  const [showKey, setShowKey] = useState(false);
  const fileRef = useRef();
  const msgs = ["Membaca foto form...", "Mendeteksi tabel pemain...", "Mengekstrak data...", "Menghitung confidence...", "Memvalidasi..."];

  const saveKey = (key) => {
    setApiKey(key);
    try { localStorage.setItem("ugolf_gemini_key", key); } catch {}
  };

  const handleFile = useCallback((file) => {
    if (!file) return;
    setImage(URL.createObjectURL(file)); setResult(null); setError(null);
    const r = new FileReader();
    r.onload = () => setImageData({ base64: r.result.split(",")[1], type: file.type || "image/jpeg" });
    r.readAsDataURL(file);
  }, []);

  const processOCR = async () => {
    if (!imageData) return;
    if (!apiKey.trim()) { setError("Masukkan Gemini API key terlebih dahulu"); return; }
    setLoading(true); setError(null); setResult(null);
    let mi = 0; setLoadingMsg(msgs[0]);
    const iv = setInterval(() => { mi = (mi + 1) % msgs.length; setLoadingMsg(msgs[mi]); }, 2500);
    try {
      const resp = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${apiKey.trim()}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            contents: [{
              parts: [
                { inline_data: { mime_type: imageData.type, data: imageData.base64 } },
                { text: SYSTEM_PROMPT + "\n\nExtract semua data dari form on green ini beserta confidence score per field. Output JSON saja, tanpa markdown backtick." }
              ]
            }],
            generationConfig: {
              temperature: 0.1,
              maxOutputTokens: 4096,
              responseMimeType: "application/json"
            }
          })
        }
      );
      if (!resp.ok) {
        const errData = await resp.json().catch(() => ({}));
        const errMsg = errData?.error?.message || `HTTP ${resp.status}`;
        throw new Error(errMsg);
      }
      const data = await resp.json();
      const text = data.candidates?.[0]?.content?.parts?.map(p => p.text || "").join("") || "";
      const cleaned = text.replace(/```json|```/g, "").trim();
      setResult(JSON.parse(cleaned));
    } catch (err) {
      let msg = err.message || "Unknown error";
      if (msg.includes("API_KEY_INVALID") || msg.includes("401")) msg = "API key tidak valid. Cek kembali key kamu di aistudio.google.com";
      else if (msg.includes("QUOTA") || msg.includes("429")) msg = "Quota habis. Coba lagi dalam 1 menit (free tier: 15 req/menit)";
      setError("Gagal memproses: " + msg);
    }
    finally { clearInterval(iv); setLoading(false); }
  };

  const exportCSV = () => {
    if (!result?.players) return;
    const calc = calcPlayers(result.players);
    const acc = calcAccuracy(result);
    const h = result.header || {};
    let csv = "No,Nama,Jam,No Kupon,Harga Kupon,ON Green,Tee Box,Revenue,Confidence\n";
    result.players.forEach((p, i) => {
      const rev = PRICE_MAP[p.harga_kupon] || 0;
      const cf = p.confidence || {};
      const avg = Math.round(FIELDS_TO_SCORE.map(f => cf[f] || 0).reduce((a, b) => a + b, 0) / FIELDS_TO_SCORE.length);
      csv += `${p.no || i + 1},"${p.nama || ""}",${p.jam || ""},${p.no_kupon || ""},${p.harga_kupon || ""},${p.on_green ? "Y" : "N"},${p.tee_box || ""},${rev},${avg}%\n`;
    });
    csv += `\nLapangan,"${h.lapangan || ""}"\nTanggal,"${h.tanggal || ""}"\nMitra T,"${h.mitra_t || ""}"\nMitra G,"${h.mitra_g || ""}"\n`;
    csv += `Total Player,${calc.totalPlayer}\nTotal ON,${calc.totalOn}\nTotal Revenue,${calc.totalRevenue}\n`;
    csv += `Tee Biru,${calc.teeB}\nTee Putih,${calc.teeP}\nTee Merah,${calc.teeM}\n`;
    csv += `\nOCR Accuracy,${acc.overall}%\nImage Quality,${acc.imgQuality ?? "N/A"}%\n`;
    if (acc.imgIssues.length) csv += `Image Issues,"${acc.imgIssues.join("; ")}"\n`;
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
    a.download = `ugolf_${(h.lapangan || "form").replace(/\s+/g, "_")}_${(h.tanggal || "").replace(/\//g, "-")}.csv`;
    a.click();
  };

  const calc = result?.players ? calcPlayers(result.players) : null;
  const acc = result ? calcAccuracy(result) : null;
  const sm = result?.summary_manual;
  const mP = sm?.total_player != null && calc ? sm.total_player === calc.totalPlayer : null;
  const mO = sm?.total_on != null && calc ? sm.total_on === calc.totalOn : null;
  const mR = sm?.total_revenue != null && calc ? sm.total_revenue === calc.totalRevenue : null;

  return (
    <div style={S.root}>
      <div style={{ marginBottom: 20, display: "flex", alignItems: "center", gap: 12 }}>
        <svg width="28" height="28" viewBox="0 0 28 28"><circle cx="14" cy="14" r="13" fill="#1a7a4a" stroke="#145a38" strokeWidth="1" /><circle cx="14" cy="10" r="3" fill="#fff" opacity=".9" /><path d="M14 13L14 22" stroke="#fff" strokeWidth="2.5" strokeLinecap="round" /><path d="M10 18L14 22L18 18" stroke="#fff" strokeWidth="2" fill="none" strokeLinecap="round" strokeLinejoin="round" /></svg>
        <div>
          <h1 style={{ fontSize: 20, fontWeight: 600, margin: 0, color: "#1a7a4a" }}>UGolf OCR Processor</h1>
          <p style={{ fontSize: 13, color: "#888", margin: "2px 0 0" }}>Upload foto form → extract → validasi akurasi</p>
        </div>
      </div>

      {/* API Key input */}
      <div style={{ marginBottom: 12, padding: "10px 14px", background: "#f8f8f8", borderRadius: 8, border: "1px solid #e8e8e8" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <span style={{ fontSize: 12, color: "#666", flexShrink: 0 }}>Gemini API Key</span>
          <div style={{ flex: 1, position: "relative" }}>
            <input
              type={showKey ? "text" : "password"}
              value={apiKey}
              onChange={e => saveKey(e.target.value)}
              placeholder="AIzaSy..."
              style={{ width: "100%", padding: "6px 32px 6px 8px", border: "1px solid #ddd", borderRadius: 6, fontSize: 12, fontFamily: "monospace", background: "#fff", outline: "none" }}
            />
            <span onClick={() => setShowKey(!showKey)} style={{ position: "absolute", right: 8, top: "50%", transform: "translateY(-50%)", cursor: "pointer", fontSize: 11, color: "#999", userSelect: "none" }}>
              {showKey ? "🙈" : "👁"}
            </span>
          </div>
        </div>
        {!apiKey && (
          <div style={{ marginTop: 6, fontSize: 11, color: "#999" }}>
            Gratis dari <a href="https://aistudio.google.com/apikey" target="_blank" rel="noreferrer" style={{ color: "#1a7a4a", textDecoration: "underline" }}>aistudio.google.com/apikey</a> — 1.500 request/hari gratis
          </div>
        )}
      </div>

      {!result && (
        <div style={S.dz} onDrop={e => { e.preventDefault(); const f = e.dataTransfer?.files?.[0]; if (f?.type.startsWith("image/")) handleFile(f); }} onDragOver={e => e.preventDefault()} onClick={() => fileRef.current?.click()}>
          <input ref={fileRef} type="file" accept="image/*" capture="environment" style={{ display: "none" }} onChange={e => handleFile(e.target.files?.[0])} />
          {image ? (
            <div style={{ position: "relative" }}>
              <img src={image} alt="" style={{ width: "100%", maxHeight: 300, objectFit: "contain", display: "block" }} />
              <div style={{ position: "absolute", bottom: 0, left: 0, right: 0, background: "linear-gradient(transparent,rgba(0,0,0,.6))", padding: "20px 12px 10px", textAlign: "center" }}>
                <span style={{ fontSize: 12, color: "#fff" }}>Tap untuk ganti foto</span>
              </div>
            </div>
          ) : (
            <div style={{ padding: "40px 20px", textAlign: "center" }}>
              <svg width="40" height="40" viewBox="0 0 40 40" fill="none" style={{ marginBottom: 12 }}><rect x="4" y="8" width="32" height="24" rx="4" stroke="#999" strokeWidth="1.5" /><circle cx="14" cy="18" r="3" stroke="#999" strokeWidth="1.5" /><path d="M8 28L15 21L19 25L25 17L32 28" stroke="#999" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" /></svg>
              <p style={{ fontSize: 14, fontWeight: 500, color: "#555", margin: 0 }}>Tap untuk pilih foto form</p>
              <p style={{ fontSize: 12, color: "#aaa", margin: "4px 0 0" }}>atau drag & drop</p>
            </div>
          )}
        </div>
      )}

      {image && !result && (
        <button style={{ ...S.btn, ...(loading ? { opacity: .7, cursor: "wait" } : {}) }} onClick={processOCR} disabled={loading}>
          {loading ? <span style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 10 }}><span style={S.spin} />{loadingMsg}</span> : "Proses OCR"}
        </button>
      )}

      {error && <div style={S.err}>{error}</div>}

      {result && acc && calc && (
        <div style={{ marginTop: 8 }}>
          {/* Accuracy card - collapsible */}
          <AccuracyCard acc={acc} />

          {/* Header */}
          <div style={S.hCard}>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "6px 16px" }}>
              {[["Lapangan", result.header?.lapangan], ["Tanggal", result.header?.tanggal], ["Mitra (T)", result.header?.mitra_t], ["Mitra (G)", result.header?.mitra_g]].map(([l, v], i) => (
                <div key={i} style={{ display: "flex", flexDirection: "column" }}>
                  <span style={{ fontSize: 10, color: "#666", textTransform: "uppercase", letterSpacing: .5 }}>{l}</span>
                  <span style={{ fontSize: 14, fontWeight: 500 }}>{v || "-"}</span>
                </div>
              ))}
            </div>
          </div>

          {/* Cross-validation */}
          <div style={S.vGrid}>
            {[[mP, "Total player", calc.totalPlayer, sm?.total_player], [mO, "Player ON", calc.totalOn, sm?.total_on], [mR, "Revenue", formatRp(calc.totalRevenue), formatRp(sm?.total_revenue)]].map(([m, l, o, mn], i) => (
              <div key={i} style={{ ...S.vCard, borderLeft: `3px solid ${m === false ? "#e53935" : m ? "#43a047" : "#ffa000"}` }}>
                <div style={{ fontSize: 11, color: "#888", fontWeight: 500, marginBottom: 3 }}>{l}</div>
                <div style={{ display: "flex", alignItems: "baseline", gap: 5 }}>
                  <span style={{ fontSize: i === 2 ? 14 : 18, fontWeight: 600 }}>{o}</span>
                  <span style={{ fontSize: 10, color: "#bbb" }}>vs</span>
                  <span style={{ fontSize: 13, color: "#888" }}>{mn ?? "?"}</span>
                </div>
                <StatusBadge match={m} />
              </div>
            ))}
            <div style={S.vCard}>
              <div style={{ fontSize: 11, color: "#888", fontWeight: 500, marginBottom: 3 }}>Tee breakdown</div>
              <div style={{ display: "flex", gap: 6, marginTop: 3 }}>
                <span style={{ ...S.tPill, background: "#e3f2fd", color: "#1565c0" }}>B:{calc.teeB}</span>
                <span style={{ ...S.tPill, background: "#f5f5f5", color: "#333" }}>P:{calc.teeP}</span>
                <span style={{ ...S.tPill, background: "#ffebee", color: "#c62828" }}>M:{calc.teeM}</span>
              </div>
              {sm?.total_meals != null && <div style={{ marginTop: 4, fontSize: 11, color: "#666" }}>Meals: {formatRp(sm.total_meals)}</div>}
            </div>
          </div>

          {/* Player table */}
          <div style={S.tWrap}>
            <div style={S.tBar}>
              <span style={{ fontSize: 13, fontWeight: 500 }}>Detail pemain ({calc.totalPlayer})</span>
              <div style={{ display: "flex", gap: 6, fontSize: 9, color: "#999" }}>
                {[["#2e7d32", "≥95%"], ["#e65100", "80-94%"], ["#c62828", "<80%"]].map(([c, l], i) => (
                  <span key={i} style={{ display: "flex", alignItems: "center", gap: 2 }}>
                    <span style={{ width: 5, height: 5, borderRadius: "50%", background: c }} />{l}
                  </span>
                ))}
              </div>
            </div>
            <div style={{ overflowX: "auto" }}>
              <table style={S.table}>
                <thead><tr>
                  {["No", "Nama", "Jam", "Kupon", "100K", "200K", "300K", "ON", "Tee", "Revenue"].map((h, i) => (
                    <th key={i} style={{ ...S.th, ...(h === "Nama" ? { textAlign: "left" } : h === "Revenue" ? { textAlign: "right" } : {}) }}>{h}</th>
                  ))}
                </tr></thead>
                <tbody>{result.players?.map((p, i) => <PlayerRow key={i} p={p} idx={i} />)}</tbody>
                <tfoot><tr style={{ background: "#f5f5f5" }}>
                  <td style={S.td} colSpan={7} /><td style={{ ...S.td, fontWeight: 500 }}>{calc.totalOn}</td><td style={S.td} />
                  <td style={{ ...S.td, textAlign: "right", fontWeight: 600, fontSize: 13 }}>{formatRp(calc.totalRevenue)}</td>
                </tr></tfoot>
              </table>
            </div>
          </div>

          {image && (
            <details style={{ marginBottom: 12 }}>
              <summary style={{ fontSize: 12, color: "#888", cursor: "pointer", padding: "6px 0" }}>Lihat foto asli</summary>
              <img src={image} alt="" style={{ width: "100%", borderRadius: 8, marginTop: 6, border: "1px solid #e0e0e0" }} />
            </details>
          )}

          {/* Actions - export always enabled */}
          <div style={{ display: "flex", gap: 10 }}>
            <button style={S.btnO} onClick={() => { setResult(null); setImage(null); setImageData(null); }}>
              Upload form lain
            </button>
            <button style={{ ...S.btn, flex: 1, marginTop: 0 }} onClick={exportCSV}>
              Export CSV {acc.overall < 95 && <span style={{ fontSize: 10, opacity: .8 }}>({acc.overall}%)</span>}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

const S = {
  root: { padding: "1.5rem 0", maxWidth: 720, margin: "0 auto", fontFamily: "'DM Sans','Segoe UI',system-ui,sans-serif", color: "#1a1a1a" },
  dz: { border: "2px dashed #ccc", borderRadius: 12, cursor: "pointer", overflow: "hidden", background: "#fafafa" },
  btn: { width: "100%", padding: "12px 20px", marginTop: 12, background: "#1a7a4a", color: "#fff", border: "none", borderRadius: 8, fontSize: 14, fontWeight: 500, cursor: "pointer" },
  btnO: { flex: 1, padding: "10px 16px", background: "transparent", color: "#1a7a4a", border: "1.5px solid #1a7a4a", borderRadius: 8, fontSize: 13, fontWeight: 500, cursor: "pointer" },
  spin: { width: 16, height: 16, border: "2px solid rgba(255,255,255,.3)", borderTopColor: "#fff", borderRadius: "50%", animation: "spin .8s linear infinite", display: "inline-block" },
  err: { marginTop: 12, padding: "10px 14px", background: "#ffebee", border: "1px solid #ef9a9a", borderRadius: 8, color: "#c62828", fontSize: 13 },
  secLabel: { fontSize: 10, fontWeight: 600, color: "#888", textTransform: "uppercase", letterSpacing: .5, marginBottom: 4 },
  pill: { display: "inline-block", padding: "2px 8px", borderRadius: 12, fontSize: 10, background: "#fff3e0", color: "#e65100", marginBottom: 2 },
  hCard: { background: "#f0f7f3", borderRadius: 10, padding: "12px 16px", marginBottom: 12, border: "1px solid #c8e6c9" },
  vGrid: { display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8, marginBottom: 12 },
  vCard: { background: "#fff", borderRadius: 8, padding: "10px 12px", border: "1px solid #e0e0e0", borderLeft: "3px solid #e0e0e0" },
  badgeOk: { display: "inline-block", marginTop: 3, fontSize: 10, fontWeight: 500, color: "#2e7d32", background: "#e8f5e9", padding: "1px 6px", borderRadius: 4 },
  badgeErr: { display: "inline-block", marginTop: 3, fontSize: 10, fontWeight: 500, color: "#c62828", background: "#ffebee", padding: "1px 6px", borderRadius: 4 },
  badgeWarn: { display: "inline-block", marginTop: 3, fontSize: 10, fontWeight: 500, color: "#e65100", background: "#fff3e0", padding: "1px 6px", borderRadius: 4 },
  tPill: { padding: "2px 6px", borderRadius: 4, fontSize: 11, fontWeight: 600 },
  tWrap: { border: "1px solid #e0e0e0", borderRadius: 10, overflow: "hidden", marginBottom: 12 },
  tBar: { display: "flex", justifyContent: "space-between", alignItems: "center", padding: "8px 12px", background: "#fafafa", borderBottom: "1px solid #e0e0e0" },
  table: { width: "100%", borderCollapse: "collapse", fontSize: 12 },
  th: { padding: "6px 4px", textAlign: "center", fontSize: 10, fontWeight: 600, color: "#666", borderBottom: "1px solid #e0e0e0", background: "#fafafa", whiteSpace: "nowrap" },
  td: { padding: "5px 4px", textAlign: "center", borderBottom: "1px solid #f0f0f0", fontSize: 12 },
  pSel: { display: "inline-block", width: 18, height: 18, lineHeight: "18px", borderRadius: "50%", background: "#1a7a4a", color: "#fff", fontSize: 7, fontWeight: 600, textAlign: "center" },
  pNot: { display: "inline-block", width: 18, height: 18, lineHeight: "18px", borderRadius: "50%", background: "#f5f5f5", color: "#ccc", fontSize: 7, textAlign: "center" },
  onY: { display: "inline-block", padding: "1px 5px", borderRadius: 3, background: "#e8f5e9", color: "#2e7d32", fontSize: 10, fontWeight: 600 },
  onN: { color: "#ccc", fontSize: 10 },
  teeB: { display: "inline-block", padding: "1px 5px", borderRadius: 3, background: "#f5f5f5", fontWeight: 600, fontSize: 10 },
};

const _ss = document.createElement("style");
_ss.textContent = "@keyframes spin{to{transform:rotate(360deg)}}";
document.head.appendChild(_ss);