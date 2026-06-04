import { useRef } from "react";

export function APITester() {
  const responseInputRef = useRef<HTMLTextAreaElement>(null);

  const testEndpoint = async (e: React.SubmitEvent) => {
    e.preventDefault();

    try {
      const endpoint = "/api/hello";
      const url = new URL(endpoint, location.href);
      const method = "GET";
      const res = await fetch(url, { method });

      const data = await res.json();
      responseInputRef.current!.value = JSON.stringify(data, null, 2);
    } catch (error) {
      responseInputRef.current!.value = String(error);
    }
  };

  return (
    <div>
      <form onSubmit={testEndpoint}>
        <button type="submit">Send</button>
      </form>
      <textarea
        ref={responseInputRef}
        readOnly
        placeholder="Response will appear here..."
      />
    </div>
  );
}
