import type { NextAuthConfig } from "next-auth";

/**
 * Lightweight, edge/proxy-compatible NextAuth configuration.
 * Contains only session, token, and route configuration without Node/Prisma database dependencies.
 */
export const authConfig = {
  trustHost: true,
  secret: process.env.AUTH_SECRET || process.env.NEXTAUTH_SECRET,
  session: { strategy: "jwt" },
  pages: {
    signIn: "/login",
  },
  providers: [],
  callbacks: {
    async jwt({ token, user }) {
      if (user) {
        token.id = user.id;
        token.username = (user as { username?: string | null }).username ?? null;
      }
      return token;
    },
    async session({ session, token }) {
      if (session.user && token.id) {
        session.user.id = token.id as string;
        (session.user as { username?: string | null }).username =
          (token.username as string | null | undefined) ?? null;
      }
      return session;
    },
  },
} satisfies NextAuthConfig;
