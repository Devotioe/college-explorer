declare namespace Cloudflare {
  interface Env {
    DB?: D1Database;
    BUCKET?: R2Bucket;
    OPENAI_API_KEY?: string;
    OPENAI_OCR_MODEL?: string;
    OPENAI_LEARNING_PATH_MODEL?: string;
    OPENAI_LEARNING_PATH_SKILLS_MODEL?: string;
    OPENAI_LEARNING_PATH_SELECT_MODEL?: string;
    OPENAI_LEARNING_PATH_SKILLS_REASONING?: string;
    OPENAI_LEARNING_PATH_SELECT_REASONING?: string;
  }
}
