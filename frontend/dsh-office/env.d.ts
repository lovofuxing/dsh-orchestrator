declare module 'virtual:office-example' {
  type Frame = import('./frames.ts').Frame
  const data: { groups: [string,...string[]][]; samples: Record<string,Frame> }
  export default data
}
