import { useEffect, useRef, useState } from "react";
import "./App.css";

const MAX_MESSAGE_LENGTH = 2000;
const STORAGE_KEY = "happy-chatbot-messages";
const API_BASE_URL = (process.env.REACT_APP_API_BASE_URL || "").replace(/\/$/, "");
const welcomeMessage = {
  role: "assistant",
  content: "Xin chào! Tôi là trợ lý học tập. Bạn muốn học gì hôm nay?",
};

function loadMessages() {
  try {
    const stored = JSON.parse(localStorage.getItem(STORAGE_KEY));
    return Array.isArray(stored) && stored.length > 0 ? stored : [welcomeMessage];
  } catch {
    return [welcomeMessage];
  }
}

function App() {
  const [messages, setMessages] = useState(loadMessages);
  const [input, setInput] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const inputRef = useRef(null);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(messages));
  }, [messages]);

  async function sendMessage() {
    const content = input.trim();
    if (!content || isLoading) {
      if (!content) setError("Vui lòng nhập nội dung trước khi gửi.");
      return;
    }
    if (content.length > MAX_MESSAGE_LENGTH) {
      setError(`Tin nhắn không được vượt quá ${MAX_MESSAGE_LENGTH} ký tự.`);
      return;
    }

    const nextMessages = [...messages, { role: "user", content }];
    setMessages(nextMessages);
    setInput("");
    setError("");
    setNotice("");
    setIsLoading(true);

    try {
      const response = await fetch(`${API_BASE_URL}/api/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ messages: nextMessages }),
      });
      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error?.message || "Không thể nhận phản hồi lúc này.");
      }
      setMessages((current) => [...current, data.message]);
      if (data.historyTrimmed) {
        setNotice("Các tin nhắn cũ đã được loại bỏ để tiết kiệm token.");
      }
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setIsLoading(false);
      inputRef.current?.focus();
    }
  }

  function handleKeyDown(event) {
    if (event.key === "Enter" && event.ctrlKey) {
      event.preventDefault();
      sendMessage();
    }
  }

  function clearConversation() {
    if (window.confirm("Bạn có chắc muốn xóa toàn bộ hội thoại không?")) {
      setMessages([welcomeMessage]);
      setError("");
      setNotice("");
    }
  }

  async function copyMessage(content) {
    await navigator.clipboard.writeText(content);
  }

  return (
    <main className="chat-shell">
      <section className="chat-card" aria-label="Happy Chatbot">
        <header className="chat-header">
          <div>
            <p className="eyebrow">HAPPY CHATBOT</p>
            <h1>Trợ lý học tập</h1>
            <p className="privacy-note">
              Tin nhắn được gửi tới Gemini API. Không nhập thông tin nhạy cảm.
            </p>
          </div>
          <button className="clear-button" type="button" onClick={clearConversation}>
            Xóa hội thoại
          </button>
        </header>

        <div className="message-list" aria-live="polite">
          {messages.map((message, index) => (
            <article className={`message ${message.role}`} key={`${message.role}-${index}`}>
              <div className="message-label">{message.role === "user" ? "Bạn" : "Happy"}</div>
              <p>{message.content}</p>
              {message.role === "assistant" && index > 0 && (
                <button
                  className="copy-button"
                  type="button"
                  onClick={() => copyMessage(message.content)}
                >
                  Sao chép
                </button>
              )}
            </article>
          ))}
          {isLoading && <div className="loading-message">Happy đang suy nghĩ...</div>}
        </div>

        {notice && <p className="notice" role="status">{notice}</p>}
        {error && <p className="error" role="alert">{error}</p>}

        <form
          className="composer"
          onSubmit={(event) => {
            event.preventDefault();
            sendMessage();
          }}
        >
          <label htmlFor="message-input">Tin nhắn</label>
          <textarea
            id="message-input"
            ref={inputRef}
            value={input}
            maxLength={MAX_MESSAGE_LENGTH}
            onChange={(event) => setInput(event.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="Nhập câu hỏi của bạn..."
            rows="4"
            disabled={isLoading}
          />
          <div className="composer-footer">
            <span>{input.length}/{MAX_MESSAGE_LENGTH} ký tự · Ctrl+Enter để gửi</span>
            <button type="submit" disabled={isLoading || !input.trim()}>
              {isLoading ? "Đang gửi..." : "Gửi"}
            </button>
          </div>
        </form>
      </section>
    </main>
  );
}

export default App;
