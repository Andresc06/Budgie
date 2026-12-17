/** An error whose message is safe and helpful to show to the person using the app. */
export class AppError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AppError';
  }
}
