export const environment = {
  production: false,
  apiUrl: 'http://127.0.0.1:8080/api',
  /**
   * Adresse de MinIO, concaténée au `path` des images renvoyé par l'API
   * (`/<bucket>/events/…`). Sans slash final.
   */
  imageBaseUrl: 'http://localhost:9000',
};
