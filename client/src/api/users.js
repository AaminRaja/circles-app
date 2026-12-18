import api from "./client";

export const getUserProfile = (id) =>
  api.get(`/users/${id}`).then((res) => res.data);