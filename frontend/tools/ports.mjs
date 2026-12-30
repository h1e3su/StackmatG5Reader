/** Cổng của giao diện, và địa chỉ của máy chủ dữ liệu mà giao diện chuyển /api sang. */

/** @param {boolean} demo */
export const ports = (demo) => (demo ? { web: 5188, api: 5189 } : { web: 5178, api: 5179 });
/** @param {boolean} demo */
export const apiUrl = (demo) => process.env.API_URL || `http://127.0.0.1:${process.env.API_PORT || ports(demo).api}`;
