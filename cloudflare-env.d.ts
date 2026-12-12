declare namespace Cloudflare {
  interface Env {
    DB?: D1Database;
    BUCKET?: R2Bucket;
    OPENAI_API_KEY?: string;
    OPENAI_OCR_MODEL?: string;
    OPENAI_LEARNING_PATH_MODEL?: string;
  }
}
