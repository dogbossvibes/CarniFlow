// Minimale Typen für pako 1.x (kommt über pdf-lib; nur inflate wird gebraucht).
declare module 'pako' {
  export function inflate(data: Uint8Array): Uint8Array;
}
