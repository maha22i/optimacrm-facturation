import { NextResponse, type NextRequest } from 'next/server';

// Lecture de l'expiration sans vérifier la signature : sert uniquement au
// routage (le backend reste seul juge). Un JWT expiré dans un cookie de session
// encore présent ne doit pas être traité comme une session ouverte.
function hasLiveSession(token: string | undefined): boolean {
  if (!token) return false;
  try {
    const payload = JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
    return typeof payload.exp === 'number' && payload.exp * 1000 > Date.now();
  } catch {
    return false;
  }
}

export function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;

  if (pathname === '/') {
    return NextResponse.redirect(new URL('/login', request.url));
  }

  const token = request.cookies.get('token')?.value;

  // Pas de redirection inverse (/login → /dashboard) sur la seule présence du
  // cookie : un cookie refusé par le serveur bloquerait sinon l'utilisateur
  // sur une page blanche. La page de connexion redirige elle-même une fois la
  // session confirmée par /auth/profile.
  if ((pathname.startsWith('/dashboard') || pathname.startsWith('/super-admin')) && !hasLiveSession(token)) {
    const res = NextResponse.redirect(new URL('/login', request.url));
    if (token) res.cookies.delete('token');
    return res;
  }

  return NextResponse.next();
}

export const config = {
  matcher: ['/((?!api|_next/static|_next/image|favicon.ico).*)'],
};
