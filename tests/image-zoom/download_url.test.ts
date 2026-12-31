import { Result } from "@praha/byethrow";
import { describe, expect, it } from "vite-plus/test";
import { validateTwimgMediaUrl } from "@/image-zoom/download-url";

describe("image-zoom download-url: validateTwimgMediaUrl (accepted)", () => {
  it("accepts a media URL and forces name=orig, keeping filename from id + format", () => {
    const result = validateTwimgMediaUrl(
      "https://pbs.twimg.com/media/AbCdEfGh12_-3?format=webp&name=large"
    );
    expect(Result.isSuccess(result)).toBe(true);
    if (Result.isSuccess(result)) {
      expect(result.value.originalUrl).toBe(
        "https://pbs.twimg.com/media/AbCdEfGh12_-3?format=webp&name=orig"
      );
      expect(result.value.filename).toBe("AbCdEfGh12_-3.webp");
    }
  });

  it("falls back to jpg when neither format param nor path extension is present", () => {
    const result = validateTwimgMediaUrl(
      "https://pbs.twimg.com/media/AbCdEfGh"
    );
    expect(Result.isSuccess(result)).toBe(true);
    if (Result.isSuccess(result)) {
      expect(result.value.filename).toBe("AbCdEfGh.jpg");
    }
  });

  it("derives the extension from a path suffix when format is absent", () => {
    const result = validateTwimgMediaUrl(
      "https://pbs.twimg.com/media/AbCdEfGh.png"
    );
    expect(Result.isSuccess(result)).toBe(true);
    if (Result.isSuccess(result)) {
      expect(result.value.filename).toBe("AbCdEfGh.png");
    }
  });
});

describe("image-zoom download-url: validateTwimgMediaUrl (rejected)", () => {
  const expectRejected = (url: string): void => {
    const result = validateTwimgMediaUrl(url);
    expect(Result.isFailure(result)).toBe(true);
  };

  it("rejects a lookalike host", () => {
    expectRejected("https://pbs.twimg.com.evil.com/media/AbCdEfGh");
  });

  it("rejects a similarly named host", () => {
    expectRejected("https://abs.twimg.com/media/AbCdEfGh");
  });

  it("rejects http (non-https) protocol", () => {
    expectRejected("http://pbs.twimg.com/media/AbCdEfGh");
  });

  it("rejects a card_img path", () => {
    expectRejected("https://pbs.twimg.com/card_img/123/AbCdEfGh?format=jpg");
  });

  it("rejects an ext_tw_video_thumb path", () => {
    expectRejected(
      "https://pbs.twimg.com/ext_tw_video_thumb/123/AbCdEfGh?format=jpg"
    );
  });

  it("rejects an id containing a literal ..", () => {
    expectRejected("https://pbs.twimg.com/media/..%2Fetc%2Fpasswd");
  });

  it("rejects an id containing an encoded slash", () => {
    expectRejected("https://pbs.twimg.com/media/abc%2Fdef");
  });

  it("rejects a disallowed format", () => {
    expectRejected("https://pbs.twimg.com/media/AbCdEfGh?format=svg");
  });

  it.each(["%E0%A4%A", "", ".jpg", "AbCd.svg"])(
    "rejects an unusable media path suffix (%j)",
    (suffix) => {
      expect(
        Result.isFailure(
          validateTwimgMediaUrl(`https://pbs.twimg.com/media/${suffix}`)
        )
      ).toBe(true);
    }
  );

  it("rejects a malformed URL", () => {
    expectRejected("not a url");
  });
});
