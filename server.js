const express = require("express");
const cors    = require("cors");
const app     = express();
const PORT    = 3000;

app.use(cors());
app.use(express.json());

// ──────────────────────────────────────────────
// CONFIGURACIÓN GROQ
// Proveedor de IA: Groq  |  Modelo: LLaMA 3 de Meta
// ──────────────────────────────────────────────
const GROQ_API_KEY = process.env.GROQ_API_KEY;
const GROQ_MODEL   = "llama3-8b-8192";
const GROQ_URL     = "https://api.groq.com/openai/v1/chat/completions";

// ──────────────────────────────────────────────
// INVENTARIO (simulación de base de datos)
// ──────────────────────────────────────────────
const inventario = [
  { nombre: "laptop",      precio: 2500000, stock: 5  },
  { nombre: "mouse",       precio: 85000,   stock: 20 },
  { nombre: "teclado",     precio: 120000,  stock: 12 },
  { nombre: "monitor",     precio: 980000,  stock: 3  },
  { nombre: "auriculares", precio: 210000,  stock: 0  },
  { nombre: "camara web",  precio: 175000,  stock: 0  },
  { nombre: "silla gamer", precio: 1350000, stock: 8  },
];

// ──────────────────────────────────────────────
// ESTADÍSTICAS
// ──────────────────────────────────────────────
let estadisticas = {
  totalSesiones: 0,
  totalMensajes: 0,
  palabrasClave: {},
};
const sesionesActivas = new Set();

function registrarMensaje(sessionId, texto) {
  if (!sesionesActivas.has(sessionId)) {
    sesionesActivas.add(sessionId);
    estadisticas.totalSesiones++;
  }
  estadisticas.totalMensajes++;

  const palabras = ["horario", "precio", "stock", "envio", "garantia",
                    "laptop", "mouse", "teclado", "monitor", "auriculares",
                    "camara", "silla", "ayuda", "hola", "gracias"];
  const textoLower = texto.toLowerCase();
  palabras.forEach((p) => {
    if (textoLower.includes(p))
      estadisticas.palabrasClave[p] = (estadisticas.palabrasClave[p] || 0) + 1;
  });
}

// ──────────────────────────────────────────────
// SISTEMA DE REGLAS (rápido, sin IA)
// ──────────────────────────────────────────────
function buscarEnInventario(texto) {
  const t = texto.toLowerCase();
  return inventario.find((p) => t.includes(p.nombre));
}

function respuestaDeInventario(producto) {
  if (producto.stock === 0) {
    return `Lo sentimos, el producto **${producto.nombre}** está agotado 😔\nPuede dejarnos su correo para notificarle cuando esté disponible: 📧 notificaciones@techstore.com`;
  }
  return `✅ **${producto.nombre.toUpperCase()}**\n💰 Precio: $${producto.precio.toLocaleString("es-CO")} COP\n📦 Unidades disponibles: ${producto.stock}`;
}

function reglas(msg) {
  const m = msg.toLowerCase().trim();

  if (/(hola|buenas|hey|buenos|saludos)/.test(m))
    return "¡Hola! 👋 Bienvenido a TechStore. Pregúntame por productos, precios, horarios o envíos.";

  if (/(horario|hora|abren|cierran|atencion|atención)/.test(m))
    return "🕐 Horarios:\n• Lunes a Viernes: 8:00 AM – 6:00 PM\n• Sábados: 9:00 AM – 2:00 PM\n• Domingos: Cerrado";

  if (/(envio|envío|domicilio|entrega|despacho)/.test(m))
    return "🚚 Envíos a todo el país.\n• Gratis en compras > $500.000 COP\n• Entrega: 1-3 días hábiles";

  if (/(garantia|garantía|defecto|falla|devolución)/.test(m))
    return "🛡️ Garantía de 12 meses en todos los productos.\n📞 300-123-4567 | garantias@techstore.com";

  if (/(precio|precios|catalogo|catálogo)/.test(m) && !/(de |del )/.test(m)) {
    const lista = inventario.map((p) => `• ${p.nombre}: $${p.precio.toLocaleString("es-CO")} COP`).join("\n");
    return `💲 Lista de precios:\n${lista}`;
  }

  if (/(gracias|adios|adiós|chao|hasta luego|bye)/.test(m))
    return "¡Gracias por contactarnos! 😊 ¡Hasta pronto!";

  // Intentar encontrar producto por nombre exacto
  const prod = buscarEnInventario(m);
  if (prod) return respuestaDeInventario(prod);

  return null; // No encontró respuesta → delegar a Groq
}

// ──────────────────────────────────────────────
// LLAMADA A GROQ (IA de respaldo)
// Proveedor: Groq  |  Modelo: LLaMA 3 (Meta)
// ──────────────────────────────────────────────
async function consultarGroq(mensajeUsuario) {
  const inventarioTexto = inventario
    .map((p) => `- ${p.nombre}: $${p.precio.toLocaleString("es-CO")} COP, stock: ${p.stock} unidades`)
    .join("\n");

  const systemPrompt = `
Eres el asistente virtual de TechStore, una tienda de tecnología colombiana.
Respondes siempre en español, de forma amable y concisa.

INVENTARIO ACTUAL:
${inventarioTexto}

REGLAS IMPORTANTES:
1. Si el usuario pregunta por un producto del inventario con cualquier sinónimo o variación 
   (ej: "portátil" = laptop, "auriculares" = audifonos, "PC" = computador), 
   responde con precio y stock usando los datos del inventario.
2. Si el stock es 0, dile que está agotado y que puede escribir a notificaciones@techstore.com.
3. Si el producto NO está en el inventario, dile que no está en el catálogo.
4. Para preguntas de horario, envío o garantía, responde con info genérica de la tienda.
5. NO inventes precios ni productos que no estén en el inventario.
6. Usa emojis con moderación.
`.trim();

  const response = await fetch(GROQ_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Authorization": `Bearer ${GROQ_API_KEY}`,
    },
    body: JSON.stringify({
      model: GROQ_MODEL,
      messages: [
        { role: "system",  content: systemPrompt   },
        { role: "user",    content: mensajeUsuario },
      ],
      max_tokens: 300,
      temperature: 0.4,
    }),
  });

  if (!response.ok) {
    const err = await response.text();
    throw new Error(`Groq error ${response.status}: ${err}`);
  }

  const data = await response.json();
  return data.choices[0].message.content.trim();
}

// ──────────────────────────────────────────────
// ENDPOINTS
// ──────────────────────────────────────────────

// POST /chat
app.post("/chat", async (req, res) => {
  const { mensaje, sessionId } = req.body;
  if (!mensaje) return res.status(400).json({ error: "Campo 'mensaje' requerido." });

  const session = sessionId || "anonimo";
  registrarMensaje(session, mensaje);

  // 1. Intentar reglas primero (rápido)
  const respuestaReglas = reglas(mensaje);
  if (respuestaReglas) {
    return res.json({ respuesta: respuestaReglas, fuente: "reglas" });
  }

  // 2. Si las reglas no resolvieron → usar Groq (IA)
  try {
    const respuestaIA = await consultarGroq(mensaje);
    return res.json({ respuesta: respuestaIA, fuente: "groq-llama3" });
  } catch (error) {
    console.error("Error Groq:", error.message);
    return res.json({
      respuesta: "No pude procesar tu consulta en este momento 😔. Intenta de nuevo o escribe 'ayuda'.",
      fuente: "error",
    });
  }
});

// GET /estadisticas
app.get("/estadisticas", (req, res) => {
  const preguntasMasFrecuentes = Object.entries(estadisticas.palabrasClave)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([palabra, veces]) => ({ palabra, veces }));

  res.json({
    totalSesiones: estadisticas.totalSesiones,
    totalMensajes: estadisticas.totalMensajes,
    preguntasMasFrecuentes,
    "Otras estadísticas": "Proveedor IA: Groq | Modelo: LLaMA 3 (Meta) | TechStore v2.0",
  });
});

// GET /inventario
app.get("/inventario", (req, res) => res.json({ inventario }));

// GET /
app.get("/", (req, res) => {
  res.json({
    mensaje: "API TechStore Chatbot ✅ — Powered by Groq + LLaMA 3",
    endpoints: [
      "POST /chat         → Enviar mensaje al chatbot",
      "GET  /estadisticas → Estadísticas de uso",
      "GET  /inventario   → Ver inventario completo",
    ],
  });
});

app.listen(PORT, () => {
  console.log(`🚀 Servidor en http://localhost:${PORT}`);
  console.log(`🤖 IA: Groq (LLaMA 3) como respaldo inteligente`);
});