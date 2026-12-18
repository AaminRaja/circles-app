import { useEffect, useState } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { MessageCircle } from "lucide-react";
import { format } from "date-fns";
import { getUserProfile } from "../api/users";
import { useAuth } from "../context/AuthContext";
import Loader from "../components/Loader";
import toast from "react-hot-toast";
import { getOrCreateConversation } from "../api/conversations";

export default function UserProfilePage() {
  const { id } = useParams();
  const { user: me } = useAuth();
  const navigate = useNavigate();

  const [profile, setProfile] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);

    getUserProfile(id)
      .then((data) => {
        if (!cancelled) setProfile(data.user);
      })
      .catch(() => {
        if (!cancelled) setProfile(null);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [id]);

  const handleMessageClick = async () => {
    if (!me) {
      navigate("/login");
      return;
    }

    try {
      const { conversation } = await getOrCreateConversation(profile._id);
      navigate(`/messages/${conversation._id}`);
    } catch (error) {
      console.error("Error creating or finding conversation:", error);
      toast.error("Failed to create or find conversation.");
    }
  };

  if (loading) return <Loader label="Loading profile…" />;
  if (!profile) {
    return (
      <div className="max-w-2xl mx-auto px-4 sm:px-6 py-8 text-text-muted">
        User not found.
      </div>
    );
  }

  const isMe = me?.id === profile._id;

  return (
    <div className="max-w-2xl mx-auto px-4 sm:px-6 py-8">
      <div className="bg-surface border border-border rounded-2xl p-5 sm:p-6 flex items-center gap-4">
        <div className="w-16 h-16 rounded-full bg-secondary-light flex items-center justify-center text-2xl font-display font-bold text-secondary shrink-0">
          {profile.username?.[0]?.toUpperCase()}
        </div>
        <div className="flex-1 min-w-0">
          <h1 className="font-display font-bold text-2xl truncate">
            {profile.username}
          </h1>
          <p className="text-sm text-text-muted mt-0.5">
            Joined {format(new Date(profile.createdAt), "MMMM yyyy")}
          </p>
        </div>
        {!isMe && (
          <button
            onClick={handleMessageClick}
            className="shrink-0 inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium rounded-full bg-primary text-white hover:bg-primary-dark transition-colors"
          >
            <MessageCircle size={16} />
            Message
          </button>
        )}
      </div>
    </div>
  );
}
