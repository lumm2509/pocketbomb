export const NoMatch = () => {
  throw new Response("Not found", { status: 404 })
}
