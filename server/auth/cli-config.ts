// Entry for the Better Auth CLI only (`npx auth@latest generate`): it reads the options
// to build the Drizzle schema. Uses a throwaway in-memory database.
import { openDatabase } from "../db/client";
import { createAuth } from "./index";

export const auth = createAuth(openDatabase(":memory:"));
