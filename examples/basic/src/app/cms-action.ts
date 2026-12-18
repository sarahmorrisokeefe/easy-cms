"use server";

import { cms } from "@/cms";
import type { FormState } from "easy-cms/next";

/** Every admin form posts here. It checks who's signed in before changing anything. */
export async function cmsAction(prev: FormState, form: FormData): Promise<FormState> {
  return cms.handleAction(prev, form);
}
