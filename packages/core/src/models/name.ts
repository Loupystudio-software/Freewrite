import { z } from "zod";

/**
 * A name or title typed by a writer. It may be blank: the editors save while
 * one is being retyped, and a file must always open again. The validator
 * warns about blank names instead.
 */
export const NameSchema = z.string();
