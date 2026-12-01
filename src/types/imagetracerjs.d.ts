declare module 'imagetracerjs' {
  interface ImageTracerApi {
    imagedataToSVG(imageData: ImageData, options?: Record<string, unknown> | string): string;
  }
  const ImageTracer: ImageTracerApi;
  export default ImageTracer;
}
