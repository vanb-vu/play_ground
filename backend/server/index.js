const http = require("node:http");

const PORT = Number(process.env.PORT || 3003);
const API_KEY = process.env.GEMINI_API_KEY;
const MODEL = process.env.GEMINI_MODEL || "gemini-3.5-flash-lite";
const MAX_MESSAGE_LENGTH = 2000;
const MAX_HISTORY_MESSAGES = 20;
const REQUEST_TIMEOUT_MS = 30000;
const SYSTEM_INSTRUCTION =
  "Bạn là Happy Chatbot, một trợ lý học tập thân thiện. " +
  "Trả lời rõ ràng bằng tiếng Việt hoặc tiếng Anh theo ngôn ngữ người dùng, " +
  "ưu tiên ví dụ và nói rõ khi không chắc chắn.";

function sendJson(response, status, body) {
  response.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "Content-Type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
  });
  response.end(JSON.stringify(body));
}

function errorResponse(code, message) {
  return { error: { code, message } };
}

function readBody(request) {
  return new Promise((resolve, reject) => {
    let body = "";

    request.on("data", (chunk) => {
      body += chunk;
      if (body.length > 200000) {
        reject(new Error("Request body too large"));
        request.destroy();
      }
    });
    request.on("end", () => resolve(body));
    request.on("error", reject);
  });
}

function validateMessages(messages) {
  if (!Array.isArray(messages) || messages.length === 0) {
    return "Messages must be a non-empty array.";
  }

  for (const message of messages) {
    if (
      !message ||
      !["user", "assistant"].includes(message.role) ||
      typeof message.content !== "string" ||
      message.content.trim().length === 0 ||
      message.content.length > MAX_MESSAGE_LENGTH
    ) {
      return "Each message must have a valid role and content up to 2,000 characters.";
    }
  }

  return null;
}

function buildContents(messages) {
  return messages
    .map((message) => ({
      role: message.role === "assistant" ? "model" : "user",
      parts: [{ text: message.content }],
    }));
}

function getProviderText(data) {
  const text = data.candidates
    ?.flatMap((candidate) => candidate.content?.parts || [])
    .filter((part) => typeof part.text === "string")
    .map((part) => part.text)
    .join("")
    .trim();

  return text || null;
}

function mapProviderError(status) {
  if (status === 401 || status === 403) {
    return ["CONFIGURATION_ERROR", "Cấu hình API key không hợp lệ hoặc không khả dụng."];
  }
  if (status === 429) {
    return ["RATE_LIMITED", "Dịch vụ đang quá tải. Vui lòng thử lại sau."];
  }
  return ["PROVIDER_ERROR", "Không thể nhận phản hồi lúc này. Vui lòng thử lại sau."];
}

async function callProvider(messages) {
  if (!API_KEY) {
    return {
      status: 500,
      body: errorResponse(
        "CONFIGURATION_ERROR",
        "Chưa cấu hình GEMINI_API_KEY cho local proxy.",
      ),
    };
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  const payload = JSON.stringify({
    systemInstruction: { parts: [{ text: SYSTEM_INSTRUCTION }] },
    contents: buildContents(messages),
  });

  try {
    let providerResponse;
    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        providerResponse = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(MODEL)}:generateContent`,
          {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              "x-goog-api-key": API_KEY,
            },
            body: payload,
            signal: controller.signal,
          },
        );
        break;
      } catch (error) {
        if (attempt === 1 || error.name === "AbortError") {
          throw error;
        }
      }
    }

    if (!providerResponse.ok) {
      console.error(`Gemini provider returned HTTP ${providerResponse.status}`);
      const [code, message] = mapProviderError(providerResponse.status);
      return {
        status: providerResponse.status === 429 ? 429 : 502,
        body: errorResponse(code, message),
      };
    }

    const data = await providerResponse.json();
    const content = getProviderText(data);
    if (!content) {
      return {
        status: 502,
        body: errorResponse("PROVIDER_ERROR", "Provider trả về phản hồi rỗng."),
      };
    }

    return { status: 200, body: { message: { role: "assistant", content } } };
  } catch (error) {
    console.error(`Gemini request failed: ${error.name}`);
    if (error.name === "AbortError") {
      return {
        status: 504,
        body: errorResponse("TIMEOUT", "Provider không phản hồi trong 30 giây."),
      };
    }
    return {
      status: 502,
      body: errorResponse("PROVIDER_ERROR", "Không thể kết nối tới dịch vụ AI."),
    };
  } finally {
    clearTimeout(timeout);
  }
}

const server = http.createServer(async (request, response) => {
  if (request.method === "OPTIONS") {
    sendJson(response, 204, {});
    return;
  }

  if (request.method === "GET" && request.url === "/health") {
    sendJson(response, 200, { status: "ok" });
    return;
  }

  if (request.method !== "POST" || request.url !== "/api/chat") {
    sendJson(response, 404, errorResponse("NOT_FOUND", "Route không tồn tại."));
    return;
  }

  try {
    const body = JSON.parse(await readBody(request));
    const validationError = validateMessages(body.messages);
    if (validationError) {
      sendJson(response, 400, errorResponse("INVALID_REQUEST", validationError));
      return;
    }

    const trimmedMessages = body.messages.slice(-MAX_HISTORY_MESSAGES);
    const result = await callProvider(trimmedMessages);
    result.body.historyTrimmed = trimmedMessages.length < body.messages.length;
    sendJson(response, result.status, result.body);
  } catch (error) {
    sendJson(
      response,
      400,
      errorResponse("INVALID_REQUEST", "Request JSON không hợp lệ."),
    );
  }
});

server.listen(PORT, () => {
  console.log(`Happy Chatbot proxy listening on http://localhost:${PORT}`);
});
