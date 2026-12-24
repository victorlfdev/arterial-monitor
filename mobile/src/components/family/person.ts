import type { FamilyLink } from "@/types";

export const nameOf = ({ name, email }: Pick<FamilyLink, "name" | "email">) => name?.trim() || email;
